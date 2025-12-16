// ===== API KEYS =====
const TMDB_KEY = "24a398c27de171fa494d537cd2343141";
const OMDB_KEY = "37aba0ed";

// ===== BASE URLS =====
const TMDB_BASE = "https://api.themoviedb.org/3";
const IMG_BASE = "https://image.tmdb.org/t/p/w500";

/*
  Upgraded script.js
  - Multi-select moods (max 3)
  - Discover uses with_genres mapped from moods
  - Hard-exclude conflicting genres for light moods
  - Overview-based trauma detection (penalize/filter)
  - Filtering before scoring + improved scoring for multiple moods
  - Preserves TV plan / year selector / other features
*/

/* ----------------- Templates & Config ----------------- */
const TEMPLATES = {
  movie: [
    {
      id: "mood",
      q: "What mood are you in? (select up to 3)",
      opts: [
        "any",
        "happy",
        "adventure",
        "thrilling",
        "thoughtful",
        "romantic",
        "fun",
        "horror",
        "mystery",
        "sci-fi",
        "fantasy",
        "documentary",
        "drama",
        "comedy",
        "traumatizing",
      ],
    },
    { id: "time", q: "How much time do you have (minutes)?", opts: ["<60", "60-120", "120+"] },
    { id: "company", q: "Alone or with others?", opts: ["alone", "group"] },
    { id: "language", q: "Preferred language?", opts: ["any", "english"] },
    { id: "year", q: "Prefer release year?", opts: ["any", "2025", "2024", "2023", "2010-2019", "2000-2009", "1990s", "1980s"] }
  ],
  tv: [
    {
      id: "mood",
      q: "What mood are you in? (select up to 3)",
      opts: [
        "any",
        "happy",
        "adventure",
        "thrilling",
        "thoughtful",
        "romantic",
        "fun",
        "horror",
        "mystery",
        "sci-fi",
        "fantasy",
        "documentary",
        "drama",
        "comedy",
        "traumatizing",
      ],
    },
    { id: "commit", q: "How many days can you commit?", opts: ["1-3", "4-7", "7+"] },
    { id: "miniseries", q: "Prefer a mini-series (quick finish)?", opts: ["yes", "no"] },
    { id: "language", q: "Preferred language?", opts: ["any", "english"] },
    { id: "epLen", q: "Episode length?", opts: ["short", "standard", "long"] },
    { id: "year", q: "Prefer release year?", opts: ["any", "2025", "2024", "2023", "2010-2019", "2000-2009", "1990s", "1980s"] }
  ],
};

// expanded genre -> mood/energy map (lowercase keys)
const GENRE_MOOD_MAP = {
  action: ["adventure", "high"],
  adventure: ["adventure", "high"],
  crime: ["thrilling", "medium"],
  thriller: ["thrilling", "high"],
  comedy: ["happy", "high"],
  family: ["fun", "medium"],
  animation: ["fun", "high"],
  romance: ["romantic", "medium"],
  drama: ["thoughtful", "low"],
  documentary: ["documentary", "low"],
  horror: ["horror", "high"],
  music: ["fun", "medium"],
  "science fiction": ["sci-fi", "high"],
  "science-fiction": ["sci-fi", "high"],
  "sci-fi": ["sci-fi", "high"],
  fantasy: ["fantasy", "medium"],
  history: ["thoughtful", "low"],
  war: ["thrilling", "high"],
  western: ["thoughtful", "medium"],
  mystery: ["mystery", "medium"],
  tv_movie: ["thoughtful", "medium"],
  reality: ["fun", "high"],
};

// mapping moods -> TMDB genre IDs (useful for discover with_genres)
const MOOD_GENRE_IDS = {
  comedy: [35],
  happy: [35, 10751],
  fun: [35, 10751],
  horror: [27],
  thriller: [53],
  romantic: [10749],
  adventure: [12, 14],
  drama: [18],
  documentary: [99],
  mystery: [9648],
  "sci-fi": [878],
  fantasy: [14],
  // add more if needed
};

/* Hard block rules for light moods (prevent horror/thriller showing for comedy etc.) */
const MOOD_BLOCKS = {
  happy: ["horror", "thriller", "crime"],
  comedy: ["horror", "thriller", "crime"],
  fun: ["horror", "war", "crime"],
  romantic: ["horror", "war", "crime"],
  "traumatizing": [] // traumatizing implies dark, so don't block
};

/* Trauma keywords to detect violent/triggering descriptions */
const TRAUMA_KEYWORDS = [
  "murder", "kill", "dead", "rape", "sexual assault", "abuse", "torture",
  "serial killer", "child abuse", "suicide", "trauma", "rape", "abusive",
  "assault", "blood", "gore", "massacre"
];

/* UI elements (assumes existing HTML) */
const el = (id) => document.getElementById(id);
const modeMovieBtn = el("mode-movie");
const modeTvBtn = el("mode-tv");
const questionsEl = el("questionForm");
const decideBtn = el("decide");
const regenerateBtn = el("regenerate");
const outputEl = el("output");
const posterEl = el("poster");
const titleEl = el("title");
const detailsEl = el("details");
const whyEl = el("why");
const gotoBtn = el("goto");
const playOnBtn = el("playOn");
const newSearchBtn = el("newSearch");

let mode = "movie";
let answers = {};     // answers.mood will be an array when multi-select enabled
let lastResults = []; // array of {item, score}

/* ----------------- Rendering questions (and TV extra inputs) ----------------- */
function setMode(m) {
  mode = m;
  // reset answers but keep TV scheduling fields as before
  answers = {};
  if (m === "tv") {
    answers.hoursPerDay = 3;
    answers.startDate = todayYYYYMMDD();
    answers.missedDays = 0;
  } else {
    answers.hoursPerDay = undefined;
    answers.startDate = undefined;
    answers.missedDays = undefined;
  }
  modeMovieBtn.classList.toggle("active", m === "movie");
  modeTvBtn.classList.toggle("active", m === "tv");
  modeMovieBtn.setAttribute("aria-pressed", m === "movie");
  modeTvBtn.setAttribute("aria-pressed", m === "tv");
  renderQuestions();
  outputEl.hidden = true;
}

modeMovieBtn.addEventListener("click", () => setMode("movie"));
modeTvBtn.addEventListener("click", () => setMode("tv"));

function renderQuestions() {
  questionsEl.innerHTML = "";
  const tpl = TEMPLATES[mode];
  tpl.forEach((q) => {
    const container = document.createElement("div");
    container.className = "q";
    const h = document.createElement("h4");
    h.textContent = q.q;
    container.appendChild(h);
    const opts = document.createElement("div");
    opts.className = "options";

    q.opts.forEach((opt) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "opt";
      b.textContent = opt;

      // Default behaviors:
      if (q.id === "mood") {
        // multi-select logic: maintain answers.mood as array (max 3)
        if (!Array.isArray(answers.mood)) answers.mood = [];
        if (answers.mood.includes(opt)) b.classList.add("selected");
        b.addEventListener("click", () => {
          // clicking 'any' clears others; clicking other moods toggles
          if (opt === "any") {
            answers.mood = ["any"];
            // remove selected from all siblings then select this
            Array.from(opts.children).forEach((s) => s.classList.remove("selected"));
            b.classList.add("selected");
            return;
          } else {
            // if 'any' is currently selected, remove it
            answers.mood = answers.mood.filter(m => m !== "any");
          }

          if (answers.mood.includes(opt)) {
            // deselect
            answers.mood = answers.mood.filter((m) => m !== opt);
            b.classList.remove("selected");
            if (answers.mood.length === 0) {
              // fallback to 'any'
              answers.mood = ["any"];
              const anyBtn = Array.from(opts.children).find(n => n.textContent === "any");
              if (anyBtn) { Array.from(opts.children).forEach(s => s.classList.remove("selected")); anyBtn.classList.add("selected"); }
            }
          } else {
            // add (limit 3)
            if (answers.mood.length >= 3) {
              alert("You can select up to 3 moods. Deselect one to add another.");
              return;
            }
            answers.mood.push(opt);
            // update UI
            b.classList.add("selected");
            // ensure 'any' not selected
            const anyBtn = Array.from(opts.children).find(n => n.textContent === "any");
            if (anyBtn) anyBtn.classList.remove("selected");
          }
        });
      } else {
        // single-select (existing behavior)
        if (!answers[q.id] && opt === "any") {
          answers[q.id] = "any";
          b.classList.add("selected");
        }
        if (answers[q.id] === opt) b.classList.add("selected");
        b.addEventListener("click", () => {
          answers[q.id] = opt;
          Array.from(opts.children).forEach((s) => s.classList.remove("selected"));
          b.classList.add("selected");
        });
      }

      opts.appendChild(b);
    });

    container.appendChild(opts);
    questionsEl.appendChild(container);
  });

  // TV scheduling card (unchanged)
  if (mode === "tv") {
    const scheduleCard = document.createElement("div");
    scheduleCard.className = "q wide";
    scheduleCard.style.marginTop = "10px";
    scheduleCard.innerHTML = `
      <h4>TV Watch Planner</h4>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <label style="font-size:13px;color:var(--muted)">
          Hours / day:
          <input id="hoursPerDay" type="number" min="0.5" step="0.5" style="width:84px;margin-left:6px;padding:6px;border-radius:6px" value="${answers.hoursPerDay ?? 3}">
        </label>
        <label style="font-size:13px;color:var(--muted)">
          Start date:
          <input id="startDate" type="date" style="margin-left:6px;padding:6px;border-radius:6px" value="${answers.startDate ?? todayYYYYMMDD()}">
        </label>
        <label style="font-size:13px;color:var(--muted)">
          Missed days (e.g. business trip):
          <input id="missedDays" type="number" min="0" step="1" style="width:84px;margin-left:6px;padding:6px;border-radius:6px" value="${answers.missedDays ?? 0}">
        </label>
      </div>
      <div style="margin-top:8px;color:var(--muted);font-size:13px">
        Use these to estimate how long it will take to finish the series.
      </div>
    `;
    questionsEl.appendChild(scheduleCard);

    setTimeout(() => {
      const h = document.getElementById("hoursPerDay");
      const sd = document.getElementById("startDate");
      const md = document.getElementById("missedDays");
      h.addEventListener("change", e => { answers.hoursPerDay = parseFloat(e.target.value) || 0; });
      sd.addEventListener("change", e => { answers.startDate = e.target.value; });
      md.addEventListener("change", e => { answers.missedDays = parseInt(e.target.value || "0", 10) || 0; });
      answers.hoursPerDay = parseFloat(h.value) || 3;
      answers.startDate = sd.value || todayYYYYMMDD();
      answers.missedDays = parseInt(md.value || "0", 10) || 0;
    }, 0);
  }
}

/* ---------- Decision / scoring pipeline ---------- */
decideBtn.addEventListener("click", () => decide());
regenerateBtn.addEventListener("click", () => regenerate());
playOnBtn.addEventListener("click", () => {
  if (lastResults.length) {
    const top = lastResults[0].item;
    if (top && top.tmdbUrl) window.open(top.tmdbUrl, "_blank");
  }
});
newSearchBtn.addEventListener("click", () => {
  answers = {}; lastResults = []; renderQuestions(); outputEl.hidden = true;
});

async function decide() {
  // fill defaults
  const tpl = TEMPLATES[mode];
  tpl.forEach(q => { if (!answers[q.id]) answers[q.id] = q.opts[0]; });

  if (mode === "tv") {
    if (!answers.hoursPerDay) answers.hoursPerDay = 3;
    if (!answers.startDate) answers.startDate = todayYYYYMMDD();
    if (!answers.missedDays) answers.missedDays = 0;
  }

  // ensure mood is array
  if (!Array.isArray(answers.mood)) answers.mood = [answers.mood || "any"];

  decideBtn.disabled = true; decideBtn.textContent = "Thinking...";
  try {
    lastResults = await fetchAndScoreCandidates(mode, answers);
    if (!lastResults || lastResults.length === 0) {
      alert("No results found. Try changing preferences.");
      return;
    }
    showResult(lastResults[0]);
  } catch (err) {
    console.error(err);
    alert("Something went wrong while fetching recommendations. See console for details.");
  } finally {
    decideBtn.disabled = false; decideBtn.textContent = "Decide For Me";
  }
}

function regenerate() {
  if (!lastResults || lastResults.length <= 1) {
    decide();
    return;
  }
  lastResults.push(lastResults.shift());
  showResult(lastResults[0]);
}

/* ----------------- Fetch + Score ----------------- */
async function fetchAndScoreCandidates(mode, answers) {
  // Discover initial candidates (uses with_genres mapping from moods if available)
  const candidates = await discoverTMDB(mode, answers);
  const shortlist = candidates.slice(0, 30); // slightly larger pool
  const detailed = await Promise.all(shortlist.map(it => fetchDetails(it, mode)));

  // Pre-filter: remove items that violate user's selected moods (hard exclude)
  const rawMoods = Array.isArray(answers.mood) ? answers.mood : [answers.mood || "any"];
  const filteredDetailed = detailed.filter(item => {
    if (!item || !item.genres) return false;
    // If user chose 'any' as only mood, allow everything
    if (rawMoods.length === 1 && rawMoods[0] === "any") return true;
    // Hard-block check: if any selected mood has block and item genre includes one blocked genre -> exclude
    if (violatesMood(rawMoods, item.genres)) return false;
    // If user selected light moods and overview contains trauma keywords -> exclude (or we could penalize; exclude preferred)
    const selectedLight = rawMoods.some(m => ["happy", "fun", "comedy", "romantic"].includes(m));
    if (selectedLight && hasTrauma(item.overview || "")) return false;
    return true;
  });

  // Score the remaining
  const scored = filteredDetailed.map(item => ({ item, score: scoreItem(item, answers) }));
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/* Use TMDB discover endpoints for an initial pool, with optional year & mood filtering */
async function discoverTMDB(mode, answers) {
  const params = new URLSearchParams();
  params.set("api_key", TMDB_KEY);
  params.set("language", "en-US");

  if (answers.language === "english") params.set("with_original_language", "en");

  // Year handling (unchanged)
  if (answers.year && answers.year !== "any") {
    const y = answers.year;
    if (/^\d{4}$/.test(y)) {
      if (mode === "movie") params.set("primary_release_year", y);
      else params.set("first_air_date_year", y);
    } else if (/^\d{4}-\d{4}$/.test(y)) {
      const [a,b] = y.split("-").map(v => parseInt(v,10));
      if (!isNaN(a) && !isNaN(b)) {
        if (mode === "movie") {
          params.set("primary_release_date.gte", `${a}-01-01`);
          params.set("primary_release_date.lte", `${b}-12-31`);
        } else {
          params.set("first_air_date.gte", `${a}-01-01`);
          params.set("first_air_date.lte", `${b}-12-31`);
        }
      }
    } else if (/\d{4}s$/.test(y) || /\d{4}s/.test(y)) {
      const decade = y.match(/(\d{4})/);
      if (decade) {
        const start = parseInt(decade[1],10);
        const end = start + 9;
        if (mode === "movie") {
          params.set("primary_release_date.gte", `${start}-01-01`);
          params.set("primary_release_date.lte", `${end}-12-31`);
        } else {
          params.set("first_air_date.gte", `${start}-01-01`);
          params.set("first_air_date.lte", `${end}-12-31`);
        }
      }
    }
  }

  // Mood -> with_genres mapping: combine genre IDs for up to 3 moods
  if (answers.mood) {
    const moods = Array.isArray(answers.mood) ? answers.mood : [answers.mood];
    const cleaned = moods.filter(m => m && m !== "any");
    const genreIds = new Set();
    cleaned.forEach(m => {
      const ids = MOOD_GENRE_IDS[m];
      if (ids && Array.isArray(ids)) ids.forEach(id => genreIds.add(id));
    });
    if (genreIds.size > 0) {
      params.set("with_genres", Array.from(genreIds).join(","));
    }
  }

  const path = mode === "movie" ? "discover/movie" : "discover/tv";
  const full = `${TMDB_BASE}/${path}?${params.toString()}`;
  const res = await fetch(full);
  if (!res.ok) throw new Error("TMDB discover failed");
  const data = await res.json();
  return data.results || [];
}

/* Fetch detailed TMDB info for an item (includes overview for trauma checks) */
async function fetchDetails(tmdbObj, mode) {
  const id = tmdbObj.id;
  try {
    const endpoint = mode === "movie" ? `${TMDB_BASE}/movie/${id}` : `${TMDB_BASE}/tv/${id}`;
    const qs = `?api_key=${TMDB_KEY}&language=en-US`;
    const res = await fetch(endpoint + qs);
    if (!res.ok) return minimalItem(tmdbObj, mode);
    const details = await res.json();

    const item = {
      id,
      tmdbId: id,
      type: mode,
      title: details.title || details.name || tmdbObj.title || tmdbObj.name,
      originalTitle: details.original_title || details.original_name || null,
      poster_path: details.poster_path || tmdbObj.poster_path || null,
      tmdbUrl: mode === "movie" ? `https://www.themoviedb.org/movie/${id}` : `https://www.themoviedb.org/tv/${id}`,
      rating: details.vote_average || tmdbObj.vote_average || 0,
      language: details.original_language || tmdbObj.original_language || "unknown",
      genres: (details.genres || []).map(g => g.name.toLowerCase()),
      overview: (details.overview || tmdbObj.overview || "").toLowerCase()
    };

    if (mode === "movie") {
      item.duration = details.runtime || tmdbObj.runtime || null;
      item.release_date = details.release_date || null;
    } else {
      item.episodes = details.number_of_episodes || tmdbObj.number_of_episodes || 0;
      item.epDuration = Array.isArray(details.episode_run_time) && details.episode_run_time.length ? details.episode_run_time[0] : (tmdbObj.episode_run_time && tmdbObj.episode_run_time[0]) || 45;
      item.first_air_date = details.first_air_date || null;
    }

    item.pacing = derivePacing(item.genres);
    item.energy = deriveEnergy(item.genres);

    return item;
  } catch (err) {
    console.warn("detail fetch failed for", id, err);
    return minimalItem(tmdbObj, mode);
  }
}

function minimalItem(obj, mode) {
  return {
    id: obj.id,
    tmdbId: obj.id,
    type: mode,
    title: obj.title || obj.name || "Unknown",
    poster_path: obj.poster_path || null,
    rating: obj.vote_average || 0,
    language: obj.original_language || "unknown",
    genres: [],
    overview: (obj.overview || "").toLowerCase(),
    duration: mode === "movie" ? null : undefined,
    episodes: mode === "tv" ? obj.number_of_episodes || 0 : undefined,
    epDuration: mode === "tv" ? (obj.episode_run_time && obj.episode_run_time[0]) || 45 : undefined,
    pacing: "medium",
    energy: "medium",
    tmdbUrl: mode === "movie" ? `https://www.themoviedb.org/movie/${obj.id}` : `https://www.themoviedb.org/tv/${obj.id}`
  };
}

/* Does a candidate violate the user's selected moods via hard blocking? (returns true if it violates -> should be excluded) */
function violatesMood(userMoods, genres) {
  // userMoods: array
  if (!Array.isArray(userMoods)) userMoods = [userMoods || "any"];
  // normalize genres lower-case
  const gset = new Set((genres || []).map(g => g.toLowerCase()));
  for (const m of userMoods) {
    const rules = MOOD_BLOCKS[m];
    if (!rules || rules.length === 0) continue;
    for (const blocked of rules) {
      if (gset.has(blocked)) return true;
    }
  }
  return false;
}

/* detects trauma words in overview */
function hasTrauma(overview) {
  if (!overview) return false;
  const text = overview.toLowerCase();
  return TRAUMA_KEYWORDS.some(k => text.includes(k));
}

/* ---------------- scoring ---------------- */
function scoreItem(c, answers) {
  // weights
  const W = { mood: 3.0, time: 3.0, language: 1.6, energy: 1.2, pacing: 1.0, mini: 1.6, commit: 1.2, year: 0.8 };

  let score = 0;
  const userMoods = Array.isArray(answers.mood) ? answers.mood : [answers.mood || "any"];

  // Mood matching: if any user mood maps to a genre present in the item, give points.
  const userMoodsEffective = userMoods.filter(m => m && m !== "any");
  if (userMoodsEffective.length > 0 && c.genres && c.genres.length) {
    for (const g of c.genres) {
      const key = g.replace(/\s+/g, "_");
      const map = GENRE_MOOD_MAP[g] || GENRE_MOOD_MAP[key] || GENRE_MOOD_MAP[g.toLowerCase()];
      if (!map) continue;
      // if any selected mood equals/implied by map[0], award
      for (const um of userMoodsEffective) {
        if (map[0] === um || (map[0] && map[0].includes && um.includes(map[0]))) {
          score += W.mood;
          // matched one mood, no need to add mood points multiple times for same item
          break;
        }
      }
      if (score >= W.mood) break;
    }
  } else {
    // if user chose "any" (or none) give small neutral
    if (userMoods.length === 1 && userMoods[0] === "any") score += 0.2;
  }

  // Movie time constraints
  if (c.type === "movie") {
    const userTime = answers.time;
    const max = parseTimeRangeToMax(userTime);
    if (c.duration) {
      if (c.duration <= max) score += W.time;
      else score += W.time * 0.25;
    } else score += W.time * 0.6;
  } else {
    // TV
    const commit = answers.commit;
    const preferMini = answers.miniseries === "yes";
    const totalMinutes = (c.episodes || 0) * (c.epDuration || 45);
    if (preferMini && (c.episodes || 0) <= 8) score += W.mini;
    const hoursPerDay = answers.hoursPerDay || 3;
    if (commit === "1-3" && totalMinutes <= 3 * 60 * hoursPerDay) score += W.commit;
    else if (commit === "4-7" && totalMinutes <= 7 * 60 * hoursPerDay) score += W.commit * 0.9;
    else if (commit === "7+") score += W.commit * 0.6;
  }

  // language
  if (answers.language) {
    if (answers.language === "any") score += W.language * 0.6;
    else if (c.language && c.language.startsWith("en") && answers.language === "english") score += W.language;
    else if (c.language === answers.language) score += W.language;
  }

  // energy/pacing
  if (answers.energy && c.energy) {
    if (answers.energy === c.energy) score += W.energy;
  }
  if (answers.epLen && c.type === "tv") {
    const map = { short: 25, standard: 45, long: 60 };
    const want = map[answers.epLen] || 45;
    if (Math.abs((c.epDuration || 45) - want) <= 15) score += W.pacing;
  }

  // year match boost
  if (answers.year && answers.year !== "any") {
    if (c.type === "movie" && c.release_date && answers.year === c.release_date.split("-")[0]) score += W.year;
    if (c.type === "tv" && c.first_air_date && answers.year === c.first_air_date.split("-")[0]) score += W.year;
  }

  // rating boost
  score += (c.rating || 6) / 10.0;

  // Trauma penalty: if user selected light moods and overview contains trauma -> heavy penalty
  const selectedLight = userMoods.some(m => ["happy", "fun", "comedy", "romantic"].includes(m));
  if (selectedLight && hasTrauma(c.overview || "")) {
    score -= 5.0; // strong penalty (effectively removes it)
  }

  // Tiny randomness (so regenerate alternates)
  score += Math.random() * 0.01;

  return score;
}

function parseTimeRangeToMax(r) {
  if (r === "<60") return 59;
  if (r === "60-120") return 120;
  return 1000;
}

/* pacing/energy helpers */
function derivePacing(genres) {
  if (!genres || !genres.length) return "medium";
  for (const g of genres) {
    const key = g.replace(/\s+/g, "_");
    if (["action", "thriller", "adventure", "science fiction", "sci-fi"].includes(g) || ["action", "thriller", "adventure", "sci_fi"].includes(key)) return "fast";
    if (["drama", "history", "documentary"].includes(g)) return "slow";
  }
  return "medium";
}
function deriveEnergy(genres) {
  if (!genres || !genres.length) return "medium";
  for (const g of genres) {
    const key = g.replace(/\s+/g, "_");
    const map = GENRE_MOOD_MAP[g] || GENRE_MOOD_MAP[key];
    if (map) return map[1] || "medium";
  }
  return "medium";
}

/* ------------------ UI: show winner + TV report ------------------ */
function showResult(scoredItem) {
  if (!scoredItem) return;
  const c = scoredItem.item;
  outputEl.hidden = false;

  titleEl.textContent = c.title;
  gotoBtn.href = c.tmdbUrl || "#";
  gotoBtn.textContent = "View on TMDB";

  if (c.type === "movie") {
    const runtime = c.duration ? `${c.duration} min` : "Runtime N/A";
    detailsEl.textContent = `Movie • ${runtime} • Rating ${c.rating || "N/A"}`;
  } else {
    const eps = c.episodes || "?";
    const epLen = c.epDuration || "?";
    const total = c.episodes ? Math.round((c.episodes * (c.epDuration || 45)) / 60) : "?";
    detailsEl.textContent = `TV • ${eps} ep • ~${epLen} min/ep • Total ~${total}h • Rating ${c.rating || "N/A"}`;
  }

  posterEl.innerHTML = "";
  if (c.poster_path) {
    const img = document.createElement("img");
    img.src = `${IMG_BASE}${c.poster_path}`;
    img.alt = c.title;
    posterEl.appendChild(img);
  } else {
    posterEl.textContent = c.title.split(" ").slice(0, 3).join(" ");
  }

  let explanation = explainScore(c, scoredItem.score);

  if (c.type === "tv") {
    const report = buildTvReport(c, answers);
    explanation = explanation + " · " + report.summary;
    whyEl.innerHTML = `
      ${explanation}
      <div style="margin-top:8px;color:var(--muted);font-size:13px;line-height:1.4">
        <strong>TV Plan</strong><br>
        Total runtime: ${report.totalHours.toFixed(2)} hours (${c.episodes || 0} eps × ${c.epDuration || "?"} min)<br>
        Hours/day: ${report.hoursPerDay} • Active days needed: ${report.activeDays} • Missed days: ${report.missedDays}<br>
        Estimated finish date: ${report.finishDateHuman}<br>
        Episodes per active day (approx): ${report.epsPerActiveDay.toFixed(2)}<br>
        ${report.note}
      </div>
    `;
  } else {
    whyEl.innerHTML = explanation;
  }
}

function explainScore(c, score) {
  const parts = [];
  const moods = Array.isArray(answers.mood) ? answers.mood : [answers.mood || "any"];
  const activeMoods = moods.filter(m => m !== "any");
  if (c.genres && c.genres.length && activeMoods.length) {
    const matched = c.genres.find(g => {
      const key = g.replace(/\s+/g, "_");
      const map = GENRE_MOOD_MAP[g] || GENRE_MOOD_MAP[key];
      return map && activeMoods.some(am => map[0] === am || (map[0] && map[0].includes && am.includes(map[0])));
    });
    if (matched) parts.push(`Matches mood(s): ${activeMoods.join(", ")} (genre: ${matched})`);
  }
  if (c.type === "movie") {
    if (c.duration) {
      const max = parseTimeRangeToMax(answers.time);
      parts.push(c.duration <= max ? `Fits your time (${answers.time})` : `Slightly longer than your time — still a good pick`);
    } else parts.push("Runtime unknown — check TMDB");
  } else {
    if (answers.miniseries === "yes" && (c.episodes || 0) <= 8) parts.push("Short/mini-series match");
    if (answers.epLen) parts.push(`Episode length ~${c.epDuration || "?"} min matches preference`);
  }
  if (answers.language && answers.language !== "any") parts.push(`Language: ${c.language}`);
  if (answers.year && answers.year !== "any") parts.push(`Filtered by year: ${answers.year}`);
  parts.push(`Rating: ${c.rating || "N/A"}`);
  parts.push(`Score: ${score.toFixed(2)}`);
  return parts.join(" · ");
}

/* ------------------ TV planning helpers ------------------ (unchanged) */
function buildTvReport(c, answers) {
  const hoursPerDay = Math.max(0.25, answers.hoursPerDay || 3);
  const missedDays = Math.max(0, parseInt(answers.missedDays || 0, 10));
  const startDate = answers.startDate || todayYYYYMMDD();

  const episodes = c.episodes || 0;
  const epMin = c.epDuration || 45;
  const totalMinutes = episodes * epMin;
  const totalHours = totalMinutes / 60.0;

  const activeDaysFloat = totalHours / hoursPerDay;
  const activeDays = Math.max(1, Math.ceil(activeDaysFloat));

  const start = new Date(startDate + "T00:00:00");
  const endOffset = (activeDays - 1) + missedDays;
  const finish = addDays(start, endOffset);
  const finishDateHuman = finish.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  const epsPerActiveDay = episodes && activeDays ? (episodes / activeDays) : 0;
  const note = missedDays > 0 ? `Note: you planned ${missedDays} missed day(s); finishing date includes those gaps.` : `No gaps planned. If you skip days later, finish date will shift accordingly.`;

  return {
    totalHours,
    hoursPerDay,
    missedDays,
    startDate,
    activeDays,
    finishDate: finish,
    finishDateHuman,
    epsPerActiveDay,
    summary: `Estimated ${totalHours.toFixed(1)}h total • ${activeDays} active day(s) needed`,
    note
  };
}
function addDays(date, days) { const d = new Date(date); d.setDate(d.getDate() + days); return d; }
function todayYYYYMMDD() { const t = new Date(); const m = (t.getMonth()+1).toString().padStart(2,"0"); const d = t.getDate().toString().padStart(2,"0"); return `${t.getFullYear()}-${m}-${d}`; }

/* ---------------- optional - OMDb lookup (not used by default) ----------------
   Example:
   const omdbResp = await fetch(`https://www.omdbapi.com/?apikey=${OMDB_KEY}&t=${encodeURIComponent(title)}&y=${year}`);
*/

/* ---------------- init ---------------- */
setMode("movie");
renderQuestions();

const heroVideo = document.getElementById("heroVideo");

if (heroVideo) {
  heroVideo.addEventListener("canplaythrough", () => {
    heroVideo.classList.add("is-ready");
  });
}
