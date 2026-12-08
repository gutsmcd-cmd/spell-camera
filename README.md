# スペルチェックカメラ / Spell Check Camera

**Offline AI: 4.1 MB one-time download / オフラインAI：初回のみ 4.1 MB ダウンロード**

看板やメニューの英語のミスを見つける。Spot English spelling mistakes on signs and menus.

- Take a photo, pick one, or snap from the live camera.
- On-device OCR (Tesseract.js, English LSTM model 3 MB plus US/UK Hunspell dictionaries, 4.1 MB in total, downloaded once from this site and checked).
- Offline spell check with Hunspell dictionaries (en_US / en_GB toggle, via nspell), fetched once and cached.
- Red squiggles under misspelled words on the photo; tap a word for suggestions. Grey dotted = the OCR wasn't sure.
- Light grammar hints (orange, clearly marked as hints): repeated words, a/an, its/it's, your/you're, then/than, could of, capital after a full stop.
- Japan-aware: romaji Japanese words (ramen, izakaya, Shinjuku…) aren't flagged; l/r and b/v mix-ups are suggested first; common sign mix-ups like "flied rice".
- Text panel with highlights, fix-all, copy corrected text, share/save the annotated PNG.
- History and personal dictionary stored locally (IndexedDB). Free, no ads, no login, no analytics. Photos never leave the device.

Credits: Tesseract.js (Apache-2.0), nspell (MIT), Hunspell dictionaries from wooorm/dictionaries (en: MIT/BSD-style SCOWL licence). App code: MIT.

## Offline AI download / オフラインAIのダウンロード

Tap **Download offline AI** once (Wi-Fi recommended). The model files come from this same site, in small parts that are each checked (SHA-256). If the connection drops it retries by itself and continues where it left off, even after closing the app. When the card says **Ready**, the AI works with no internet, in the browser, the installed app (PWA) and the Android app alike.

「オフラインAIをダウンロード」を一度押すだけ（Wi-Fi推奨）。モデルはこのサイトから小分けで届き、1つずつ検査（SHA-256）します。途中で切れても自動で再試行し、アプリを閉じても続きから再開。「準備完了」と出たら、ブラウザ・ホーム画面アプリ・Androidアプリのどれでもネットなしで使えます。
