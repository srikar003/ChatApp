// Dependency-free expression evaluator for the calculator.
//
// No `eval`. Parses an infix expression string into RPN via the shunting-yard
// algorithm, then evaluates it. Supports operator precedence, parentheses,
// unary minus, factorial, percent, powers, roots, logs and trig.
//
// Accepts the display glyphs the calculator uses (× ÷ − √ π …) and normalizes
// them internally, so the UI and the engine can speak the same symbols.

const FUNCS = {
  sin: (x, deg) => Math.sin(deg ? (x * Math.PI) / 180 : x),
  cos: (x, deg) => Math.cos(deg ? (x * Math.PI) / 180 : x),
  tan: (x, deg) => Math.tan(deg ? (x * Math.PI) / 180 : x),
  ln:  (x) => Math.log(x),
  log: (x) => Math.log10(x),
  sqrt: (x) => {
    if (x < 0) throw new Error('nan');
    return Math.sqrt(x);
  },
};

const CONSTS = { pi: Math.PI, e: Math.E };

// precedence + associativity for infix operators. Unary minus binds tightest
// (Excel-style: −3^2 === 9), which also keeps 2^−3 well-defined.
const OPS = {
  '+': { prec: 2, right: false, fn: (a, b) => a + b },
  '-': { prec: 2, right: false, fn: (a, b) => a - b },
  '*': { prec: 3, right: false, fn: (a, b) => a * b },
  '/': { prec: 3, right: false, fn: (a, b) => {
    if (b === 0) throw new Error('div0');
    return a / b;
  } },
  '^': { prec: 4, right: true, fn: (a, b) => Math.pow(a, b) },
  'u': { prec: 6, right: true, unary: true, fn: (a) => -a },
};

function factorial(n) {
  if (n < 0 || !Number.isInteger(n)) throw new Error('nan');
  if (n > 170) throw new Error('overflow'); // beyond this JS returns Infinity
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

// Turn the raw string into a flat list of tokens, normalizing display glyphs
// and inserting implicit-multiplication operators (e.g. "2(3)" -> "2*(3)").
function tokenize(input) {
  const s = input
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/√/g, 'sqrt')
    .replace(/π/g, 'pi');

  const tokens = [];
  let i = 0;
  const prev = () => tokens[tokens.length - 1];
  const prevIsValue = () => {
    const p = prev();
    return p && (p.type === 'num' || p.type === 'const' ||
      p.value === ')' || p.value === '!' || p.value === '%');
  };

  while (i < s.length) {
    const c = s[i];

    if (c === ' ') { i++; continue; }

    if ((c >= '0' && c <= '9') || c === '.') {
      let num = '';
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        num += s[i++];
      }
      if (prevIsValue()) tokens.push({ type: 'op', value: '*' }); // 2(  ) etc
      tokens.push({ type: 'num', value: parseFloat(num) });
      continue;
    }

    if (/[a-z]/.test(c)) {
      let name = '';
      while (i < s.length && /[a-z]/.test(s[i])) name += s[i++];
      if (prevIsValue()) tokens.push({ type: 'op', value: '*' });
      if (FUNCS[name]) tokens.push({ type: 'func', value: name });
      else if (CONSTS[name] !== undefined) tokens.push({ type: 'const', value: CONSTS[name] });
      else throw new Error('unknown:' + name);
      continue;
    }

    if (c === '-') {
      // unary when at start, or following an operator or open paren
      const p = prev();
      const unary = !p || (p.type === 'op' && p.value !== ')') || p.value === '(';
      tokens.push({ type: 'op', value: unary ? 'u' : '-' });
      i++;
      continue;
    }

    if ('+*/^'.includes(c)) { tokens.push({ type: 'op', value: c }); i++; continue; }
    if (c === '!' || c === '%') { tokens.push({ type: 'post', value: c }); i++; continue; }
    if (c === '(') {
      if (prevIsValue()) tokens.push({ type: 'op', value: '*' });
      tokens.push({ type: 'paren', value: '(' });
      i++;
      continue;
    }
    if (c === ')') { tokens.push({ type: 'paren', value: ')' }); i++; continue; }

    throw new Error('bad:' + c);
  }
  return tokens;
}

// Shunting-yard: infix tokens -> RPN output queue.
function toRPN(tokens) {
  const out = [];
  const stack = [];
  for (const t of tokens) {
    if (t.type === 'num' || t.type === 'const') {
      out.push(t.type === 'const' ? { type: 'num', value: t.value } : t);
    } else if (t.type === 'func') {
      stack.push(t);
    } else if (t.type === 'post') {
      out.push(t); // postfix applies to the operand already emitted
    } else if (t.type === 'op') {
      const o1 = OPS[t.value];
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.type === 'func') { out.push(stack.pop()); continue; }
        if (top.type === 'op') {
          const o2 = OPS[top.value];
          if (o2.prec > o1.prec || (o2.prec === o1.prec && !o1.right)) {
            out.push(stack.pop());
            continue;
          }
        }
        break;
      }
      stack.push(t);
    } else if (t.value === '(') {
      stack.push(t);
    } else if (t.value === ')') {
      while (stack.length && stack[stack.length - 1].value !== '(') out.push(stack.pop());
      if (!stack.length) throw new Error('paren');
      stack.pop(); // discard '('
      if (stack.length && stack[stack.length - 1].type === 'func') out.push(stack.pop());
    }
  }
  while (stack.length) {
    const top = stack.pop();
    if (top.value === '(') throw new Error('paren');
    out.push(top);
  }
  return out;
}

function evalRPN(rpn, deg) {
  const st = [];
  for (const t of rpn) {
    if (t.type === 'num') { st.push(t.value); continue; }
    if (t.type === 'func') {
      if (!st.length) throw new Error('arity');
      st.push(FUNCS[t.value](st.pop(), deg));
      continue;
    }
    if (t.type === 'post') {
      if (!st.length) throw new Error('arity');
      const a = st.pop();
      st.push(t.value === '!' ? factorial(a) : a / 100);
      continue;
    }
    if (t.type === 'op') {
      const op = OPS[t.value];
      if (op.unary) {
        if (!st.length) throw new Error('arity');
        st.push(op.fn(st.pop()));
      } else {
        if (st.length < 2) throw new Error('arity');
        const b = st.pop();
        const a = st.pop();
        st.push(op.fn(a, b));
      }
    }
  }
  if (st.length !== 1) throw new Error('arity');
  return st[0];
}

// Public: evaluate an expression string. Throws on malformed / incomplete
// input; callers use that to keep the previous preview.
export function evaluate(expr, opts = {}) {
  if (!expr || !expr.trim()) throw new Error('empty');
  const result = evalRPN(toRPN(tokenize(expr)), !!opts.deg);
  if (!Number.isFinite(result)) throw new Error('nan');
  return result;
}

// Format a number for display: thousands separators on the integer part,
// trims float noise, falls back to exponential for very large/small values.
export function formatNumber(n) {
  if (!Number.isFinite(n)) return 'Error';
  if (n === 0) return '0';

  const abs = Math.abs(n);
  if (abs >= 1e15 || (abs < 1e-9 && abs > 0)) {
    return n.toExponential(6).replace(/\.?0+e/, 'e');
  }

  const rounded = parseFloat(n.toFixed(10));
  const [intPart, decPart] = String(rounded).split('.');
  const sign = intPart.startsWith('-') ? '-' : '';
  const digits = sign ? intPart.slice(1) : intPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (decPart ? '.' + decPart : '');
}
