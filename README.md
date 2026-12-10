# Steven Vocab — iOS Companion App (PWA)

An installable, offline-ready iOS web app designed specifically to sync with your **Steven-Look-up** Chrome Extension (v1.6.0+) via a **Private GitHub Gist** so you can review and practice your vocabulary anywhere on your iPhone.

## Features
- **🔍 Dedicated Clean Look Up Page (v2.2.0)**: Full-page, distraction-free EN ↔ VI lookup tab with instant IPA + US audio, quick **US Voice Switcher** right on the page, full 3-card bilingual AI explanations + collocations, optional Context Sentence, Click-to-Lookup Chain Lookup (`← Back`), Google Images link, Recent Lookups history, and 1-tap **Save to Book/Album**.
- **🔊 US Voice Switcher & Speed Control**: Pick your favorite US English voice for **OpenAI TTS** (`Alloy`, `Nova`, `Coral`, `Sage`, `Shimmer`, `Ash`, `Echo`, `Onyx`, `Fable`, `Marin`, `Cedar`), **Groq Orpheus** (`Autumn`, `Diana`, `Hannah`, `Austin`, `Daniel`, `Troy`), or **ElevenLabs** (`Sarah`, `Rachel`, `Adam`, `Josh`, or custom Voice ID), adjust speaking speed (`0.75×–1.15×`), and test live with **`🔊 Test`** (zero Google/browser speech).
- **🎯 Today Tab**: Daily Focus 3 words, mastery breakdown bar (`New → Learning → Active → Mastered`), streak badge, due review launcher, and 1-tap `✓ Used` real-life checkoff.
- **⚡ Practice Tab**:
  - **Active Recall Flashcards**: `Due / To Learn / All` decks across 4 modes — `EN→VI`, `VI→EN`, `⌨️ Type Cloze` (fuzzy typo tolerance + 1st-letter hints), and `🎧 Listen` (US audio-first).
  - **✍️ AI Sentence Coach**: Single Word mode (with clickable collocation chunks) + **Focus 3 Mini-Story** mode, instant coaching (`Rating`, `Feedback`, playable US `Natural Version`, `Vietnamese Tip`, `Follow-up Question`), and offline `✓ Save & Mark Used`.
- **📄 PDF Tab (Built-in Offline PDF Reader)**: Import any PDF from your iPhone **Files** app with a private on-device library + last-page resume; tap any word on a page for instant EN↔VI definitions, contextual AI explanation, US pronunciation, Google Images link, and 1-tap Save to a Book.
- **📚 Vocab Tab**: Books & Albums with tags, search, sort, mastery & `⚠ Tricky` filters, `#Situation` topic tags (`Work`, `Daily Talk`, `Movies`, `Writing`, `Tech`), full 3-card explanations, personal sentences, and slide-up **Add / Edit Word** sheet with **Auto-fill**.
- **⚙️ Sync & Settings (Top Bar Gear)**: Zero server, 100% private secret Gist (`steven-lookup-sync.json`), automatic two-way merge with deletion tracking — API keys stay strictly local on each device.

## 2-Minute Setup on iPhone

### 1. Host the App Free on GitHub Pages (or Netlify / Cloudflare Pages)
1. Push the `Steven-Look-up-iOS` folder to a GitHub repository (e.g. `steven-vocab-ios`).
2. In the GitHub repo: **Settings → Pages → Source: Deploy from a branch (`main` / root)** → **Save**.
3. Open your live HTTPS URL (e.g., `https://<your-username>.github.io/steven-vocab-ios/`) in **Safari on iPhone**.
4. Tap **Share (↑) → Add to Home Screen → Add**.

### 2. Link Chrome Extension ↔ iPhone (Private GitHub Gist)
1. Create a GitHub Personal Access Token with **only** the `gist` scope:
   `https://github.com/settings/tokens/new?description=Steven-Look-up+Vocab+Sync&scopes=gist`
2. In **Steven-Look-up Chrome Extension** Side Panel → **Data → 📱 iOS / GitHub Gist Sync…** → paste the token → click **Save & Sync Now**.
3. In **Steven Vocab iOS App** → **Sync** tab → paste the exact same token → tap **⇄ Save & Sync Now**.
   - The iOS app automatically discovers the exact private Gist created by Chrome — no need to copy the Gist ID!
