# Skydive 📱🎙️

Your personal Android voice assistant — **it listens, it never talks.**
When Skydive wants to say something, it **writes the reply on your screen**
(in the app, and in a floating panel over any other app).

Think of it like the voice + phone-control features of desktop AI apps,
brought to your own Android phone:

- 🎙️ **Always listening** (foreground service) — say **"Hey Nova"** and it answers.
- ⚡ **Name questions answer in milliseconds** — "Hey Nova, tumhara naam kya hai?"
  is handled by an on-phone matcher, no internet, no AI round-trip.
- 📱 **Controls your phone by voice** — open apps, torch, Wi-Fi/Bluetooth panels,
  volume, brightness, DND, calls, SMS, WhatsApps, alarms, timers, notes,
  screenshots, camera, YouTube/Google search, Maps…
- 🖱️ **Screen automation** (with Accessibility ON) — Home/Back/Recents,
  "tap <button text>", "type karo <text>", scroll, lock screen, screenshot.
- 🧠 **AI brain for everything else** — chat/questions stream in token-by-token
  from **Google Gemini (free AI Studio key)** or **OpenAI**, whichever you pick
  in Settings. If the AI needs a phone action, it replies with an `ACTION:`
  line and Skydive executes it on the spot.
- 🔔 **"Meri notifications padho"** — reads your recent notifications aloud…
  as text, obviously. 😉

> The assistant's name (and wake word) is **Nova** by default — change it any
> time in **Settings → Apna assistant**. Everything else (language Hindi/English,
> follow-up window, floating bubble, auto-start after reboot) is configurable too.

---

## 📥 Install the APK (easiest)

1. Open this repo's **Actions** tab → latest **"Build Skydive APK"** run →
   download the **`skydive-debug-apk`** artifact and unzip it.
   *(The same APK is also attached to the `skydive-latest` GitHub Release — direct download: `releases/download/skydive-latest/app-debug.apk`.)*
2. Copy `app-debug.apk` to your phone and tap it to install.
   Android will ask to allow installs from your browser/files app — allow it
   (this is normal for personal apps; it's your own build).
3. Open **Skydive** and tap **"🎙️ Sunna shuru karo"**, then grant the permissions
   in the **🔐 Permissions** card (see walkthrough below).

## 🔐 First-run permission walkthrough (2 minutes)

| Permission | Why | How |
|---|---|---|
| 🎙️ Microphone | To hear you | Tap **Allow** in the card |
| 🫧 Floating bubble | Answers over any app | Opens Settings → turn Skydive ON |
| ♿ Accessibility | Home/Back/tap/screenshot | Settings → **Installed apps → Skydive → ON** (this is the "hands") |
| 🔔 Notification access | "Notifications padho" | Allow Skydive in Notification access |
| 📞 Contacts/Call/SMS | "Mummy ko call karo", SMS, WhatsApp-by-name | **Allow** (3-in-1 button) |
| 🔆 Brightness control | "Brightness 40% karo" | Allow in system settings screen |
| 🌙 Do Not Disturb access | "DND on karo" | Allow Skydive |
| 🔋 Battery optimization OFF | So Android doesn't kill the always-listening service | **Allow** (recommended!) |

## 🧠 Add your free AI key (Gemini)

Phone commands work **without** any key. The key is only for questions/chat/jokes/etc.

1. In Skydive: **⚙️ Settings → 🧠 AI dimaag**
2. Tap **"Free Gemini key lo ↗"** → opens Google AI Studio →
   sign in → **Create API key** → copy it.
3. Paste it in the **API key** field → **🔌 Connection test karo** →
   **💾 Save karo**.

Default model `gemini-2.5-flash-lite` is fast and cheap/free-tier friendly.
Prefer OpenAI? Switch the provider chip, paste an `sk-…` key, model defaults
to `gpt-4o-mini`. Both are fully configurable.

## 🗣️ Things to say (English + Hinglish both work)

```
Hey Nova, tumhara naam kya hai?        ← instant local reply ⚡
Hey Nova, time kya hai? / Battery kitni hai?
WhatsApp kholo · YouTube kholo · Camera kholo
Torch on karo · Wi-Fi band karo · Bluetooth on karo
Volume badhao · Volume 40% karo · Brightness kam karo · Phone silent karo
Mummy ko call karo
Rahul ko WhatsApp par message karo: kal milte hain
<naam> ko message karo hello, kaise ho
Subah 7 baje ka alarm lagao · 5 minute ka timer lagao
Note karo: doodh lana hai      →   Mere notes batao
Screenshot lo · Home jao · Wapas jao · Recent apps kholo
Meri notifications padho · Notifications clear karo
Google karo IPL ka score · Patna station par navigate karo
Arijit Singh ke gaane bajao
Settings par tap karo · type karo hello world      (Accessibility ON)
Help / Tum kya-kya kar sakte ho?
Koi joke sunao                                  ← AI (needs key)
```

After any reply you have ~12 seconds (configurable) to just keep talking
without the wake word — like a real conversation.

## ⚙️ How it works

```
You speak ─▶ SpeechRecognizer (on-device engine when available, else Google)
          ─▶ Wake-word check ("Hey <name>" / follow-up window / push-to-talk)
          ─▶ CommandRouter  ── instant match? ──▶ ToolExecutor does it NOW ──▶ text reply
                              └─ no match ─▶ AiClient streams Gemini/OpenAI ──▶ text appears live
                                              (or ACTION: line ─▶ ToolExecutor)
Replies are always TEXT: app screen card + floating overlay panel over any app.
```

- **Why is the name reply so fast?** Name/time/battery/torch/etc. never leave
  the phone. The router matches them locally (usually <50 ms after recognition)
  and Skydive even acks a bare "Hey Nova" from *partial* results before you
  finish the sentence.
- **Wake word** uses Android's speech recognizer in a restart loop inside a
  microphone foreground service. It is not a dedicated hotword chip
  (like Porcupine) — on some phones the recognizer relies on Google's engine,
  which needs the Google app updated and works best with internet access.
  On-device recognition (Android 12+, when the phone ships it) is preferred
  automatically. Typed commands always work, recognizer or not.
- **Android reality checks:** since Android 10, apps can't silently toggle
  Wi-Fi/Bluetooth/airplane mode — Skydive opens the correct system panel and
  the reply text tells you exactly that. Screenshots need the Accessibility
  service (Android blocks screenshots otherwise).

## 🛠️ Build it yourself

Requires Android Studio (recommended) or JDK 17 + Android SDK 35:

```bash
cd android-app
./gradlew assembleDebug
# APK → app/build/outputs/apk/debug/app-debug.apk
```

Or just open the `android-app/` folder in **Android Studio** and press
▶ Run / **Build → Build APK(s)**. No key or config needed to build —
the API key is entered inside the app at runtime.

Every push touching `android-app/**` also builds the APK on GitHub Actions
(`.github/workflows/build-skydive-apk.yml`) and uploads it as an artifact.

## 📂 Project layout

```
android-app/
└── app/src/main/java/com/skydive/assistant/
    ├── MainActivity.kt                  Compose UI: home orb, reply card,
    │                                    permissions card, settings
    ├── service/AssistantService.kt      Always-on FGS: wake-word loop,
    │                                    routing, AI streaming glue
    ├── speech/SpeechEngine.kt           Endless SpeechRecognizer loop
    ├── brain/CommandRouter.kt           Instant local command matching
    ├── brain/ToolExecutor.kt            Does the actions, writes the reply
    ├── brain/AiClient.kt                Gemini/OpenAI streaming + ACTION:
    ├── accessibility/MyAccessibilityService.kt   Home/Back/tap/type/screenshot
    ├── overlay/OverlayController.kt     Floating bubble + answer panel
    ├── notifications/NotificationsListener.kt    "Padho" notification cache
    ├── data/SettingsStore.kt            Name, keys, toggles (all in-app)
    └── state/AssistantBus.kt            Shared UI/service state (StateFlows)
```

## 🔒 Privacy

- Voice commands are processed on-device first; only unmatched questions go
  to *your own* Gemini/OpenAI key.
- The API key is stored only in the app's private storage on your phone.
  Don't share this APK with your key inside — keys are added at runtime, so
  the APK itself contains no secrets.
- The optional Accessibility service only acts on your voice commands
  (tap text / type / navigate / screenshot); it never reads passwords.

## 🚀 Ideas for v2 (happy to build with you)

- Picovoice Porcupine dedicated hotword (lower battery, works screen-off)
- Whisper.cpp fully-offline Hindi/Hinglish recognition
- "Open my last WhatsApp chat" / read-new-messages automation flows
- Screen understanding: "Is OTP aaya hai?" → reads the code on screen and types it
- Multiple language auto-detect per utterance

---
Made for personal use. APK is a debug build — perfect for your own phone,
not for the Play Store (yet 😉).
