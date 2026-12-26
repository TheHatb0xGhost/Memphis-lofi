// Cloudflare Worker: lofi-dewey-radio (Production)
// 24/7 Live Stream Web Player & Stream Edge Relay

import { handleStripeRequest, isStripePath } from "./stripe.js";

const GCS_BASE = "https://storage.googleapis.com/memphis-media-hub-assets/lofi-radio";

const PLAYLIST = [
  { title: "2 AM Midnight Ride", artist: "Memphis Tape Collective", file: "2%20AM%20Midnight%20Ride%20(cc3f9982).wav", duration: 191 },
  { title: "Dewey Station ID: Red, Hot & Blue", artist: "Daddy-O Dewey Phillips", file: "Dewey_master.mp3", duration: 190 },
  { title: "Neon Streetlights", artist: "Memphis Tape Collective", file: "Neon%20Streetlights%20(c7d57ea7).wav", duration: 182 },
  { title: "Southern Haze", artist: "Memphis Tape Collective", file: "Southern%20Haze%20(cc8b520a).wav", duration: 194 },
  { title: "Dusty Cassette", artist: "Memphis Tape Collective", file: "Dusty%20Cassette%20(c0aa6f7a).wav", duration: 201 },
  { title: "Jack Pirtle's Chicken", artist: "Memphis Tape Collective", file: "Jack%20Pirtle's%20chicken%20(b0f57804).wav", duration: 180 },
  { title: "Subtle Glitch", artist: "Memphis Tape Collective", file: "Subtle%20Glitch%20(c3bb9869).wav", duration: 185 },
  { title: "Speak & Spell Hook", artist: "Memphis Lo-Fi Drop", file: "MEMPHIS_x5f_SpeakAndSpell_x5f_hook.wav", duration: 15 },
  { title: "Sip 'N Screw", artist: "Memphis Tape Collective", file: "Sip%20'N%20Screw%20(98e7ab0b).wav", duration: 174 },
  { title: "Late Shift Legacy", artist: "Memphis Tape Collective", file: "Late%20Shift%20Legacy%20(bc856603).wav", duration: 165 },
  { title: "Biscuits in the Bag", artist: "Memphis Tape Collective", file: "Biscuits%20in%20the%20Bag%20(8e84462a).wav", duration: 152 },
  { title: "Lost Highway Drop", artist: "Memphis Tape Collective", file: "Lost%20Highway%20Drop%20(e590d836).wav", duration: 175 },
  { title: "Lonesome Whistle Remix", artist: "Memphis Tape Collective", file: "Lonesome%20Whistle%20Remix%20(5f9796d1).wav", duration: 184 },
  { title: "Left my Mark", artist: "Memphis Tape Collective", file: "Left%20my%20Mark%20(dbd9a5cd).wav", duration: 192 },
  { title: "Sock Hop Showdown", artist: "Memphis Tape Collective", file: "Sock%20Hop%20Showdown%20(9c5ecae1).wav", duration: 199 },
  { title: "Kiss Through Glass", artist: "Memphis Tape Collective", file: "Kiss%20Through%20Glass%20(257b96fc).wav", duration: 201 },
  { title: "Pining Under Moonlight", artist: "Memphis Tape Collective", file: "Pining%20Under%20Moonlight%20(59c49e37).wav", duration: 188 },
  { title: "Ghost Tape", artist: "Memphis Tape Collective", file: "Ghost%20Tape%20(9c674272).wav", duration: 142 }
];

const TOTAL_CYCLE_SECONDS = PLAYLIST.reduce((sum, item) => sum + item.duration, 0);

function getSyncTrack() {
  const now = Math.floor(Date.now() / 1000);
  let cyclePos = now % TOTAL_CYCLE_SECONDS;
  for (let i = 0; i < PLAYLIST.length; i++) {
    const item = PLAYLIST[i];
    if (cyclePos < item.duration) {
      const nextIndex = (i + 1) % PLAYLIST.length;
      return {
        track: item,
        index: i,
        seekSeconds: cyclePos,
        nextTrack: PLAYLIST[nextIndex]
      };
    }
    cyclePos -= item.duration;
  }
  return { track: PLAYLIST[0], index: 0, seekSeconds: 0, nextTrack: PLAYLIST[1] };
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Red, Hot and Blue — Dewey Phillips Radio | 24/7 Memphis Lo-Fi</title>
    <meta name="description" content="24/7 Memphis Lo-Fi Radio broadcast live from WHBQ. Dedicated AI tribute to legendary DJ Dewey Phillips.">
    <meta name="author" content="Dewey Phillips Radio">
    <meta property="og:title" content="Red, Hot and Blue — Dewey Phillips Radio">
    <meta property="og:description" content="24/7 Memphis Lo-Fi Radio broadcasting live on WHBQ. Tell 'em Phillips sentcha!">
    <meta property="og:type" content="website">
    <style>
        :root { --gold:#d4af37; --hot:#ff4500; --cream:#f5f0e1; --dark:#080811; --panel:#121324; --panel-border:#232542; --blue:#1a237e; }
        * { margin:0; padding:0; box-sizing:border-box; }
        body { background:var(--dark); color:var(--cream); font-family:'Georgia',serif; min-height:100vh; text-align:center; padding:2rem 1rem; }
        .container { max-width:880px; margin:0 auto; }
        .radio-bar { height:4px; width:100%; background:linear-gradient(90deg,var(--gold),var(--hot),var(--blue)); margin-bottom:2rem; border-radius:2px; }
        .freq { font-family:'Courier New',monospace; font-size:0.9rem; color:var(--hot); letter-spacing:0.3em; text-transform:uppercase; }
        .on-air { display:inline-flex; align-items:center; gap:0.5rem; padding:0.35rem 0.9rem; background:rgba(255,69,0,0.15); border:1px solid var(--hot); border-radius:20px; font-size:0.75rem; text-transform:uppercase; letter-spacing:0.18em; color:var(--hot); margin-bottom:1.5rem; font-weight:700; }
        .on-air::before { content:''; width:9px; height:9px; background:var(--hot); border-radius:50%; box-shadow:0 0 10px var(--hot); animation:pulse 1.4s infinite; }
        @keyframes pulse { 0%,100% { opacity:1; transform:scale(1); } 50% { opacity:0.4; transform:scale(0.85); } }
        h1 { font-size:clamp(2.5rem,8vw,4.5rem); font-weight:900; line-height:1; margin-bottom:0.5rem; background:linear-gradient(135deg,#fff,#f5f0e1); -webkit-background-clip:text; -webkit-text-fill-color:transparent; }
        .tagline { font-size:clamp(1rem,3vw,1.5rem); color:var(--hot); font-style:italic; margin-bottom:1.5rem; letter-spacing:0.05em; }
        .hero-desc { font-size:1.08rem; line-height:1.8; color:rgba(250,243,224,0.85); max-width:640px; margin:0 auto 2rem; }

        .music-player { background:linear-gradient(165deg,#121324,#0b0c16); border:1px solid var(--gold); box-shadow:0 12px 36px rgba(0,0,0,0.6), 0 0 24px rgba(212,175,55,0.15); border-radius:18px; padding:2rem 1.8rem; margin:2.5rem auto; max-width:540px; text-align:left; position:relative; overflow:hidden; }
        .music-player::before { content:''; position:absolute; top:0; left:0; right:0; height:3px; background:linear-gradient(90deg,var(--hot),var(--gold),var(--hot)); }
        .player-top { display:flex; justify-content:space-between; align-items:center; margin-bottom:1.4rem; }
        .player-label { font-family:'Courier New',monospace; font-size:0.75rem; text-transform:uppercase; letter-spacing:0.2em; color:var(--gold); font-weight:700; }
        .live-tag { font-family:'Courier New',monospace; font-size:0.7rem; color:#fff; background:#c1272d; padding:0.2rem 0.6rem; border-radius:4px; font-weight:700; letter-spacing:0.1em; display:flex; align-items:center; gap:5px; }
        .live-tag span { width:6px; height:6px; background:#fff; border-radius:50%; animation:pulse 1s infinite; }

        .player-body { display:flex; align-items:center; gap:1.25rem; margin-bottom:1.5rem; }
        .vinyl-record { width:74px; height:74px; border-radius:50%; background:radial-gradient(circle, #2a2a2a 20%, #111 21%, #111 38%, #222 39%, #111 60%, #1a1a1a 80%, #000 100%); border:2px solid rgba(212,175,55,0.4); display:flex; align-items:center; justify-content:center; flex-shrink:0; box-shadow:0 4px 12px rgba(0,0,0,0.5); transition:transform 0.4s ease; }
        .vinyl-record.spinning { animation:spin 3.2s linear infinite; }
        .vinyl-label { width:28px; height:28px; border-radius:50%; background:var(--gold); border:2px solid #000; box-shadow:inset 0 0 4px rgba(0,0,0,0.8); }
        @keyframes spin { 100% { transform:rotate(360deg); } }

        .track-meta { flex-grow:1; min-width:0; }
        .meta-pill { font-family:'Courier New',monospace; font-size:0.68rem; text-transform:uppercase; letter-spacing:0.18em; color:var(--hot); font-weight:700; margin-bottom:0.3rem; }
        .track-title { font-size:1.25rem; font-weight:800; color:var(--cream); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .track-artist { font-size:0.92rem; color:rgba(250,243,224,0.7); margin-top:0.2rem; }

        .equalizer { display:flex; align-items:flex-end; gap:3px; height:20px; margin-top:0.6rem; }
        .eq-bar { width:4px; background:var(--gold); border-radius:2px; height:4px; transition:height 0.15s ease; }
        .equalizer.active .eq-bar:nth-child(1) { animation:eq 0.8s ease-in-out infinite; }
        .equalizer.active .eq-bar:nth-child(2) { animation:eq 1.1s ease-in-out infinite 0.2s; }
        .equalizer.active .eq-bar:nth-child(3) { animation:eq 0.7s ease-in-out infinite 0.4s; }
        .equalizer.active .eq-bar:nth-child(4) { animation:eq 1.2s ease-in-out infinite 0.1s; }
        .equalizer.active .eq-bar:nth-child(5) { animation:eq 0.9s ease-in-out infinite 0.3s; }
        .equalizer.active .eq-bar:nth-child(6) { animation:eq 1.3s ease-in-out infinite 0.5s; }
        .equalizer.active .eq-bar:nth-child(7) { animation:eq 0.75s ease-in-out infinite 0.2s; }
        .equalizer.active .eq-bar:nth-child(8) { animation:eq 1.05s ease-in-out infinite 0.4s; }
        @keyframes eq { 0%,100% { height:4px; } 50% { height:18px; } }

        .player-bar { display:flex; align-items:center; justify-content:space-between; gap:1.5rem; background:rgba(0,0,0,0.35); padding:0.9rem 1.2rem; border-radius:12px; border:1px solid rgba(250,243,224,0.06); }
        .ctrl-btn { background:linear-gradient(135deg,var(--hot),#d83a00); color:#fff; border:none; width:52px; height:52px; border-radius:50%; display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:0 4px 14px rgba(255,69,0,0.4); transition:all 0.2s ease; flex-shrink:0; }
        .ctrl-btn:hover { transform:scale(1.06); filter:brightness(1.1); }
        .ctrl-btn:active { transform:scale(0.96); }
        .ctrl-btn svg { fill:#fff; width:22px; height:22px; }

        .vol-wrap { display:flex; align-items:center; gap:0.6rem; flex-grow:1; max-width:180px; }
        .vol-wrap span { font-size:0.9rem; }
        .vol-wrap input[type=range] { width:100%; accent-color:var(--gold); cursor:pointer; }

        .stream-info { font-size:0.8rem; color:rgba(250,243,224,0.6); margin-top:1rem; display:flex; justify-content:space-between; align-items:center; font-family:'Courier New',monospace; }
        .next-track-label { color:var(--gold); }

        section { margin:0 auto 2.5rem; max-width:820px; }
        .panel { background:var(--panel); border:1px solid rgba(250,243,224,0.08); border-radius:14px; padding:2rem 1.75rem; text-align:left; }
        .panel.red { border-top:3px solid var(--gold); }
        .panel.hot { border-top:3px solid var(--hot); }
        .panel.blue { border-top:3px solid var(--blue); }
        h2 { font-size:1.5rem; font-weight:800; margin-bottom:0.4rem; }
        .section-kicker { font-family:'Courier New',monospace; font-size:0.72rem; text-transform:uppercase; letter-spacing:0.25em; color:var(--hot); margin-bottom:0.6rem; }
        .panel p { font-size:1.02rem; line-height:1.75; color:rgba(250,243,224,0.82); margin-bottom:1rem; }
        .timeline { display:grid; grid-template-columns:auto 1fr; gap:0.4rem 1rem; margin:0.5rem 0 0; font-size:0.95rem; }
        .timeline .yr { font-family:'Courier New',monospace; color:var(--hot); font-weight:700; }
        .timeline .ev { color:rgba(250,243,224,0.8); }
        .hotline { margin-top:1rem; padding:1.5rem 2rem; background:linear-gradient(135deg,rgba(196,30,58,0.15),rgba(26,35,126,0.15)); border:1px solid rgba(196,30,58,0.3); border-radius:12px; text-align:center; }
        .hotline-label { font-size:0.8rem; text-transform:uppercase; letter-spacing:0.2em; color:var(--hot); margin-bottom:0.5rem; }
        .hotline-number { font-size:1.8rem; font-weight:700; color:var(--cream); text-decoration:none; letter-spacing:0.05em; display:inline-block; }
        .hotline-number:hover { color:var(--gold); }
        .social-links { display:flex; flex-wrap:wrap; gap:0.75rem; justify-content:center; margin:1.25rem 0 0; }
        .social-links a { display:inline-flex; align-items:center; gap:0.5rem; padding:0.7rem 1.2rem; border:1px solid rgba(250,243,224,0.15); border-radius:8px; color:var(--cream); text-decoration:none; font-size:0.9rem; transition:all 0.3s ease; }
        .social-links a:hover { border-color:var(--hot); background:rgba(255,69,0,0.1); }
        .footer { margin-top:3rem; font-size:0.8rem; color:rgba(250,243,224,0.4); }
    </style>
</head>
<body>
<div class="container">
  <div class="radio-bar"></div>
  <div class="freq">WHBQ • Broadcast from Memphis to the World</div>
  <div class="on-air">24/7 Live Stream</div>
  <h1>Dewey Phillips</h1>
  <p class="tagline">Red, Hot and Blue</p>
  <p class="hero-desc">The legendary voice of Memphis radio. Original AI-engineered 24/7 Lo-Fi instrumentals, restored archival voice drops, and live listener requests straight out of WHBQ.</p>

  <section class="music-player" aria-label="Memphis Lofi Radio Live Stream">
    <div class="player-top">
      <div class="player-label">WHBQ RED, HOT & BLUE • LIVE LO-FI FEED</div>
      <div class="live-tag"><span></span>ON AIR</div>
    </div>

    <div class="player-body">
      <div class="vinyl-record" id="vinylRecord">
        <div class="vinyl-label"></div>
      </div>
      <div class="track-meta">
        <div class="meta-pill" id="statusPill">READY TO STREAM</div>
        <div class="track-title" id="trackTitle">2 AM Midnight Ride</div>
        <div class="track-artist" id="trackArtist">Memphis Tape Collective</div>
        <div class="equalizer" id="equalizer">
          <div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div>
          <div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div><div class="eq-bar"></div>
        </div>
      </div>
    </div>

    <div class="player-bar">
      <button class="ctrl-btn" id="streamBtn" title="Play Broadcast">
        <svg id="playSvg" viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"></polygon></svg>
        <svg id="pauseSvg" viewBox="0 0 24 24" style="display:none;"><rect x="5" y="4" width="4" height="16"></rect><rect x="15" y="4" width="4" height="16"></rect></svg>
      </button>

      <div class="vol-wrap">
        <span>🔈</span>
        <input type="range" id="volSlider" min="0" max="1" step="0.05" value="0.9">
        <span>🔊</span>
      </div>
    </div>

    <audio id="audioStream" preload="none"></audio>

    <div class="stream-info">
      <div>NEXT UP: <span class="next-track-label" id="nextTrackLabel">Dewey Station ID</span></div>
      <div>LIVE SYNC</div>
    </div>
  </section>

  <section class="panel red">
    <div class="section-kicker">About Dewey</div>
    <h2>The Man on the Record</h2>
    <p><strong>Dewey Phillips</strong> (1926–1968) was a pioneering American radio DJ who broadcast on <strong>WHBQ</strong> in Memphis, Tennessee, from 1949 to 1958, and on Memphis radio until his death in 1968. His manic, free-form style made him the voice of Mid-South youth and one of the most influential disc jockeys in American radio history.</p>
    <p>On the evening of <strong>July 8, 1954</strong>, Dewey dropped the needle on Elvis Presley's "That's All Right" and spun it over and over as the switchboard lit up — giving the King his first radio play and helping birth rock 'n' roll.</p>
    <div class="timeline">
      <span class="yr">1926</span><span class="ev">Born in Crump, Tennessee; raised in Adamsville, Tennessee.</span>
      <span class="yr">1949</span><span class="ev">"Red, Hot & Blue" becomes a Memphis radio institution on WHBQ.</span>
      <span class="yr">1954</span><span class="ev">First DJ to play Elvis Presley — "That's All Right," spun till the switchboard glowed.</span>
      <span class="yr">1950s</span><span class="ev">Breaks the color line on Southern radio, spinning Black R&B to a white audience.</span>
      <span class="yr">1968</span><span class="ev">Dewey Phillips dies in Memphis at age 42. The legend lives on.</span>
    </div>
  </section>

  <section class="panel hot">
    <div class="section-kicker">The Color Line</div>
    <h2>Breaking Segregation on the Dial</h2>
    <p>In the Jim Crow South of the 1950s, radio was as segregated as the water fountains. Dewey Phillips ignored all of it. He played B.B. King, Rufus Thomas, Junior Parker, and Muddy Waters alongside the country his white audience expected — and he did it at prime time, on the biggest station in Memphis.</p>
    <p>By treating a Howlin' Wolf record and a Hank Williams record as equally valid, Dewey Phillips did on the air what the lawyers would spend decades doing in the courts. He didn't just play music — <strong>he broke the color line on Southern radio</strong>.</p>
  </section>

  <section class="panel blue">
    <div class="section-kicker">Listen • Call</div>
    <h2>Tune In • Call In</h2>
    <p>The request line is open 24/7. Call Dewey's request line at (901) 589-4275. It is answered live — your voice and request could be featured on the next live episode.</p>
    <div class="hotline">
      <div class="hotline-label">The Request Line</div>
      <a href="tel:+19015894275" class="hotline-number">(901) 589-4275</a>
    </div>
    <div class="social-links">
      <a href="https://www.youtube.com/@DeweyPhillipsRadio" target="_blank">YouTube Live</a>
      <a href="https://www.tiktok.com/@DeweyPhillipsRadio" target="_blank">TikTok</a>
      <a href="https://x.com/Daddy0Dewey" target="_blank">X / Threads</a>
    </div>
  </section>

  <div class="footer">
    <p><strong>Dewey Phillips Radio</strong> • Memphis, TN</p>
    <p>A tribute project. Dewey Phillips (1926–1968) was the pioneering WHBQ DJ who gave Elvis Presley his first radio play on July 8, 1954. Fernwood Records was founded by Slim Wallace in Memphis. AI Audio Stream Disclosure: Voice and music elements are produced as educational and historical tribute media.</p>
  </div>
  <div class="radio-bar" style="margin-top:2rem;"></div>
</div>

<script>
(function() {
  const playlist = ${JSON.stringify(PLAYLIST)};
  const totalCycle = ${TOTAL_CYCLE_SECONDS};
  const gcsBase = "${GCS_BASE}";

  const audio = document.getElementById("audioStream");
  const playBtn = document.getElementById("streamBtn");
  const playSvg = document.getElementById("playSvg");
  const pauseSvg = document.getElementById("pauseSvg");
  const vinyl = document.getElementById("vinylRecord");
  const eq = document.getElementById("equalizer");
  const trackTitle = document.getElementById("trackTitle");
  const trackArtist = document.getElementById("trackArtist");
  const statusPill = document.getElementById("statusPill");
  const nextTrackLabel = document.getElementById("nextTrackLabel");
  const volSlider = document.getElementById("volSlider");

  let isPlaying = false;
  let currentTrackIdx = 0;

  function getActiveSchedule() {
    const epochSec = Math.floor(Date.now() / 1000);
    let rem = epochSec % totalCycle;
    for (let i = 0; i < playlist.length; i++) {
      if (rem < playlist[i].duration) {
        return { index: i, seek: rem };
      }
      rem -= playlist[i].duration;
    }
    return { index: 0, seek: 0 };
  }

  function updateTrackDisplay(idx) {
    const t = playlist[idx];
    trackTitle.textContent = t.title;
    trackArtist.textContent = t.artist;
    const nextIdx = (idx + 1) % playlist.length;
    nextTrackLabel.textContent = playlist[nextIdx].title;
  }

  function playTrackAt(idx, seek) {
    currentTrackIdx = idx;
    const t = playlist[idx];
    updateTrackDisplay(idx);
    audio.src = gcsBase + "/" + t.file;
    if (seek && seek > 0) {
      audio.currentTime = seek;
    }
    audio.play().then(() => {
      setPlayState(true);
    }).catch(err => {
      console.warn("Autoplay block or network lag:", err);
      setPlayState(false);
    });
  }

  function setPlayState(playing) {
    isPlaying = playing;
    if (playing) {
      playSvg.style.display = "none";
      pauseSvg.style.display = "block";
      vinyl.classList.add("spinning");
      eq.classList.add("active");
      statusPill.textContent = "BROADCASTING LIVE";
      statusPill.style.color = "var(--gold)";
    } else {
      playSvg.style.display = "block";
      pauseSvg.style.display = "none";
      vinyl.classList.remove("spinning");
      eq.classList.remove("active");
      statusPill.textContent = "PAUSED";
      statusPill.style.color = "var(--cream)";
    }
  }

  playBtn.addEventListener("click", () => {
    if (!isPlaying) {
      const sched = getActiveSchedule();
      playTrackAt(sched.index, sched.seek);
    } else {
      audio.pause();
      setPlayState(false);
    }
  });

  audio.addEventListener("ended", () => {
    const next = (currentTrackIdx + 1) % playlist.length;
    playTrackAt(next, 0);
  });

  audio.addEventListener("error", () => {
    console.warn("Audio load error, advancing track...");
    const next = (currentTrackIdx + 1) % playlist.length;
    playTrackAt(next, 0);
  });

  volSlider.addEventListener("input", (e) => {
    audio.volume = parseFloat(e.target.value);
  });

  const init = getActiveSchedule();
  updateTrackDisplay(init.index);
})();
</script>
</body>
</html>`;

function bindTelegramEnv(env) {
  if (!env) return;
  if (env.TG_BOT_TOKEN) globalThis.TG_BOT_TOKEN = env.TG_BOT_TOKEN;
  if (env.TG_CHAT_ID) globalThis.TG_CHAT_ID = env.TG_CHAT_ID;
}

export default {
  async fetch(request, env, ctx) {
    bindTelegramEnv(env);
    const url = new URL(request.url);
    if (isStripePath(url.pathname)) {
      return handleStripeRequest(request, env, ctx);
    }
    return handleRequest(request);
  }
};

async function handleRequest(request) {
  const url = new URL(request.url);

  if (url.pathname === "/" || url.pathname === "/index.html") {
    return new Response(HTML, {
      headers: {
        "content-type": "text/html;charset=UTF-8",
        "cache-control": "public, max-age=60"
      }
    });
  }

  if (url.pathname === "/stream" || url.pathname === "/live") {
    const sched = getSyncTrack();
    const trackUrl = `${GCS_BASE}/${sched.track.file}`;
    return Response.redirect(trackUrl, 302);
  }

  if (url.pathname === "/api/now-playing") {
    const sched = getSyncTrack();
    return new Response(JSON.stringify({
      status: "live",
      station: "WHBQ — Red, Hot and Blue",
      now_playing: {
        title: sched.track.title,
        artist: sched.track.artist,
        elapsed_seconds: sched.seekSeconds,
        duration: sched.track.duration,
        stream_url: `${GCS_BASE}/${sched.track.file}`
      },
      next_up: {
        title: sched.nextTrack.title,
        artist: sched.nextTrack.artist
      },
      call_in_number: "(901) 589-4275"
    }), {
      headers: {
        "content-type": "application/json",
        "access-control-allow-origin": "*",
        "cache-control": "no-cache"
      }
    });
  }

  const bmodeResponse = handleBMode(request, url);
  if (bmodeResponse) return bmodeResponse;

  return new Response("Not Found", { status: 404 });
}

var BMODE_AUDIO_URL = "https://deweyphillipsradio.com/audio/bm-greeting.mp3";
var BMODE_WEBHOOK_URL = "https://deweyphillipsradio.com/twiml/recording-notification";

function bmodeTwiml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Play>${BMODE_AUDIO_URL}</Play>
  <Record maxLength="120" timeout="10" beep="true" trim="trim-silence" recordingStatusCallback="${BMODE_WEBHOOK_URL}" recordingStatusCallbackMethod="POST" />
  <Hangup />
</Response>`;
}

function handleBMode(request, url) {
  const path = url.pathname;
  const method = request.method;
  if ((method === "GET" || method === "POST") && path === "/twiml/bmode") {
    return new Response(bmodeTwiml(), {
      headers: {
        "content-type": "text/xml;charset=UTF-8",
        "Cache-Control": "no-cache, no-store, must-revalidate"
      }
    });
  }
  if (method === "POST" && path === "/twiml/recording-notification") {
    return handleRecordingNotification(request);
  }
  return null;
}

async function handleRecordingNotification(request) {
  const body = await request.text();
  const params = new URLSearchParams(body);
  const callSid = params.get("CallSid") || "";
  const recordingUrl = params.get("RecordingUrl") || "";
  const recordingDuration = params.get("RecordingDuration") || "0";
  const recordingStatus = params.get("RecordingStatus") || "";
  if (recordingStatus === "completed") {
    const shortSid = callSid.slice(-12).toUpperCase();
    const tgMsg = `New Dewey voicemail received\nCall: ...${shortSid}\nDuration: ${recordingDuration}s\n${recordingUrl || "No recording URL"}`;
    if (typeof globalThis.TG_BOT_TOKEN !== "undefined" && globalThis.TG_BOT_TOKEN && typeof globalThis.TG_CHAT_ID !== "undefined" && globalThis.TG_CHAT_ID) {
      try {
        await fetch(
          `https://api.telegram.org/bot${globalThis.TG_BOT_TOKEN}/sendMessage`,
          {
            method: "POST",
            headers: { "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              chat_id: globalThis.TG_CHAT_ID,
              text: tgMsg,
              disable_web_page_preview: "true"
            })
          }
        );
      } catch (e) {}
    }
  }
  return new Response("OK", { status: 200, headers: { "content-type": "text/plain" } });
}
