# Secret Chat App — Complete Setup Guide

## What you're building

A React Native Android app that looks and works as a real Calculator.
Typing your secret PIN on the keypad and pressing **=** opens the hidden chat.
Messages vanish **5 seconds** after being read. Messages are AES-256 encrypted
so Firebase cannot read them.

---

## Prerequisites

Install these tools first (Windows):

| Tool | Version | Where |
|------|---------|-------|
| Node.js | 18 LTS or newer | https://nodejs.org |
| JDK 17 | Temurin build | https://adoptium.net |
| Android Studio | Latest | https://developer.android.com/studio |
| React Native CLI | Latest | `npm install -g react-native-cli` |

Inside Android Studio → SDK Manager, install:
- Android SDK Platform 34
- Android SDK Build-Tools 34.0.0
- NDK 26.1.10909125

Set environment variables (System Properties → Environment Variables):
```
ANDROID_HOME = C:\Users\<you>\AppData\Local\Android\Sdk
Path += %ANDROID_HOME%\platform-tools
Path += %ANDROID_HOME%\tools
JAVA_HOME = C:\Program Files\Eclipse Adoptium\jdk-17...
```

---

## Step 1 — Firebase setup

1. Go to https://console.firebase.google.com
2. **Create a new project** (any name, disable Google Analytics)
3. Click **"</> Web"** to add a web app — name it anything
4. Copy the `firebaseConfig` object shown
5. Open `firebaseConfig.js` and paste it in
6. Change `APP_SECRET` to any random string (keep it consistent across both builds)

Enable Firestore:
- Firebase Console → Build → Firestore Database → Create database → Start in test mode

Apply security rules:
- Firestore → Rules tab → paste contents of `firestore.rules` → Publish

---

## Step 2 — Bootstrap from React Native template (one time)

The Android build needs two things this repo doesn't include:
1. The Gradle wrapper JAR (`gradle-wrapper.jar`) — binary file
2. App icon images (`mipmap-*` folders) — PNG files

Get them in one step by initialising a temporary RN project and copying:

```powershell
# In a temporary location (NOT inside ChatApp)
cd C:\Temp
npx react-native@0.73.6 init ChatAppTemp
# Wait for it to finish, then copy the missing files:
xcopy /E /Y C:\Temp\ChatAppTemp\android\gradle C:\Users\srika\Claude\Projects\ChatApp\android\gradle\
xcopy /E /Y "C:\Temp\ChatAppTemp\android\app\src\main\res\mipmap-hdpi"   "C:\Users\srika\Claude\Projects\ChatApp\android\app\src\main\res\mipmap-hdpi\"
xcopy /E /Y "C:\Temp\ChatAppTemp\android\app\src\main\res\mipmap-mdpi"   "C:\Users\srika\Claude\Projects\ChatApp\android\app\src\main\res\mipmap-mdpi\"
xcopy /E /Y "C:\Temp\ChatAppTemp\android\app\src\main\res\mipmap-xhdpi"  "C:\Users\srika\Claude\Projects\ChatApp\android\app\src\main\res\mipmap-xhdpi\"
xcopy /E /Y "C:\Temp\ChatAppTemp\android\app\src\main\res\mipmap-xxhdpi" "C:\Users\srika\Claude\Projects\ChatApp\android\app\src\main\res\mipmap-xxhdpi\"
xcopy /E /Y "C:\Temp\ChatAppTemp\android\app\src\main\res\mipmap-xxxhdpi" "C:\Users\srika\Claude\Projects\ChatApp\android\app\src\main\res\mipmap-xxxhdpi\"
# Clean up
rmdir /S /Q C:\Temp\ChatAppTemp
```

(Optional) Replace the default RN icon with a real calculator icon:
- Download any free calculator icon as PNG
- Use Android Studio's **Image Asset** tool (right-click `res` → New → Image Asset)
- This sets all the mipmap sizes at once

---

## Step 3 — Install dependencies

```powershell
cd C:\Users\srika\Claude\Projects\ChatApp
npm install
```

---

## Step 4 — Generate the Android debug keystore

```powershell
cd android\app
keytool -genkey -v -keystore debug.keystore -alias androiddebugkey `
  -keyalg RSA -keysize 2048 -validity 10000 `
  -storepass android -keypass android `
  -dname "CN=Android Debug,O=Android,C=US"
```

---

## Step 5 — Build the APK

### Debug build (easiest, install directly):
```powershell
cd C:\Users\srika\Claude\Projects\ChatApp
npx react-native run-android
```
Or build the APK file:
```powershell
cd android
.\gradlew assembleDebug
```
APK location: `android\app\build\outputs\apk\debug\app-debug.apk`

### Release build (for sharing):
```powershell
# Generate release keystore (one time only)
cd android\app
keytool -genkey -v -keystore release.keystore -alias chatapp `
  -keyalg RSA -keysize 2048 -validity 10000

# Build
cd ..
$env:KEYSTORE_PASS = "yourpassword"
$env:KEY_PASS = "yourpassword"
.\gradlew assembleRelease
```
APK: `android\app\build\outputs\apk\release\app-release.apk`

---

## Step 6 — Install on both Android devices

### Via USB:
```powershell
adb install android\app\build\outputs\apk\debug\app-debug.apk
```

### Via file transfer:
1. Copy the APK to your phone via USB, WhatsApp, email, etc.
2. On the Android phone: Settings → Security → **Allow unknown sources** (or "Install unknown apps" for the browser/file manager you use)
3. Tap the APK file to install

---

## Step 7 — First use

### Person A (sets up the PIN):
1. Open the "Calculator" app
2. A subtle hint says "Type your secret PIN, then ="
3. Type any 4–8 digit number (this becomes your PIN) → press **=**
4. Type the same digits again → press **=**
5. The Room Setup screen appears
6. Either generate a random room code or type one
7. Share the **room code** with Person B (say it out loud, or use another app once)

### Person B:
1. Open "Calculator" on their device
2. Same first-time PIN setup (they choose their own PIN — PINs don't need to match)
3. Enter the **same room code** as Person A
4. Start chatting

### Subsequent launches:
- Open Calculator → type your PIN → press **=** → chat opens

---

## How the secret works

- The app shows a fully working calculator
- Typing a sequence of digits that matches your stored PIN + pressing **=** opens the chat
- Any other input just does normal arithmetic
- To a bystander it looks like a calculator

---

## Message lifecycle

```
You type & send
        ↓
Message stored encrypted in Firebase
        ↓
Other person opens chat → message appears → marked "seen"
        ↓
5-second countdown visible on message
        ↓
Message deleted from Firebase (disappears on both devices)
```

---

## Change your PIN

From the Calculator, if you want to reset: this requires clearing app data
(Android Settings → Apps → Calculator → Storage → Clear Data) which also
clears the room code. Then set up a new PIN and room code.

---

## Both people must use the same build

Since `APP_SECRET` in `firebaseConfig.js` is part of the encryption key, both
devices must use APKs built from the same source with the same `APP_SECRET`.
Simply share the built APK file with the other person.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| "Unable to resolve module" | Run `npm install` again |
| Gradle build fails | Check `ANDROID_HOME` and `JAVA_HOME` env vars |
| App crashes on launch | Make sure `firebaseConfig.js` has real Firebase values |
| Messages not syncing | Check internet connection; verify Firestore rules are published |
| PIN not working | Clear app data and set up again |
