# 🎬 What Should I Watch Tonight? — Decision Engine

**One choice. Zero overwhelm.**

A lightweight, opinionated web app that asks a few quick questions (mood, time, company, language, and TV-specific planning) and returns *one perfect pick* — not a list. Built for people who want a confident answer, not endless scrolling. ✨

---

# 🚀 Why this exists

Choosing what to watch should be fast and fun — not exhausting. This app fights decision fatigue by delivering a single, highly-considered recommendation using TMDB + OMDb data, a rules-based scorer, and smart filters (mood-aware, trauma-aware, time constraints, and TV watch planning). Perfect for solo nights, group movie nights, or binge-planning a new series.

---

# 🧠 Key features

* 🎯 **Single pick**: Returns one best match, not a long list. Makes the choice easy and fast.
* 🧭 **Mood-aware**: Multi-select moods (up to 3). Uses genre mapping + overview keyword checks to avoid bad tone matches. ✅
* ⛔ **Safety-aware**: Filters or penalizes traumatic/dark content when the user asks for light picks.
* ⏱️ **Time-aware**: Enforces runtime constraints for movies and commitment constraints for TV.
* 📅 **TV Watch Planner**: Input hours/day, start date, and missed days → get total runtime, active days needed, episodes/day, and estimated finish date.
* 🎨 **Cinematic, eye-friendly UI**: Netflix-inspired theme, animated hero banner (video fallback), and a large result card focused on clarity.
* 🔁 **Regenerate**: Rotate through alternate top picks (one at a time).

---

# 🛠️ Tech stack

* Plain HTML / CSS / JavaScript (static web app)
* TMDB API (poster, runtime, ratings, details)
* OMDb (optional — IMDb ratings)

Files:

* `index.html` — UI + hero
* `styles.css` — Netflix-ish theme
* `script.js` — discover → details → score → result pipeline

---

# ⚡ Quick start (local)

1. Clone the repo

```bash
git clone <your-repo-url>
cd what-should-i-watch
```

2. Add API keys inside `script.js` (or wire to env + build step)

```js
// inside script.js
const TMDB_KEY = "YOUR_TMDB_KEY";
const OMDB_KEY = "YOUR_OMDB_KEY"; // optional
```

3. Serve locally (recommended — do **not** open `index.html` with file://)

```bash
# Python
python -m http.server 8000
# or VSCode Live Server
```

4. Open `http://localhost:8000` and test. 🎉

---

# 🔧 Customization & tips

* **Improve mood accuracy**: Extend `MOOD_GENRE_IDS` and `TRAUMA_KEYWORDS` in `script.js`.
* **Add user feedback loop**: Add a `Not this mood` button to down-rank similar titles (localStorage).
* **Swap hero**: Drop `media/banner.mp4` and `media/banner.jpg` for a custom cinematic background.
* **Rate limits**: TMDB rate limits exist — the app caps detail fetches and uses caching-friendly behavior.

---

# 🧩 How it works (brief)

1. User answers quick questions (movie vs TV branch).
2. App calls TMDB discover (optionally filters by mood → `with_genres`).
3. Fetches details for top candidates (runtime, episodes, overview).
4. Filters bad matches (hard blocks, trauma keywords) and scores remaining items with weighted rules.
5. Shows the top pick; `Regenerate` rotates alternatives.

---

# 🤝 Contributing

PRs welcome! Useful contributions:

* Expand mood → genre mappings
* Improve trauma keyword list (careful: sensitivity required)
* Add a feedback collection flow
* Accessibility improvements

---

# 📣 License & credits

MIT © Your Name

Data & images via TMDB / OMDb (observe their terms). Video/banners are user-supplied or royalty-free assets.

---

# 📬 Need help?

If you want I can:

* Write a short release-ready README banner image
* Create a Tweet/LinkedIn launch post
* Convert to React or Next.js and add deploy scripts

Say the word — let’s ship it! 🚀


