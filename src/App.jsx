import { useState, useEffect, useCallback } from "react";

const ACCENT = "#4ade80";
const BG = "#0f0f0f";
const SURFACE = "#1a1a1a";
const BORDER = "#2a2a2a";
const INPUT_ID = "hf-upload";
const MAX_OUTPUT_PX = 8000; // cap to avoid OOM

const PRESETS = [
  {
    name: "Low Res Rescue",
    desc: "Smooth out artifacts from small/compressed source images",
    settings: { upscale: 4, blur: 1.5, toneQuantize: 40, toneThreshold: 140 },
  },
  {
    name: "Balanced",
    desc: "Good general starting point for most images",
    settings: { upscale: 3, blur: 0.5, toneQuantize: 30, toneThreshold: 160 },
  },
  {
    name: "Reduce Islands",
    desc: "Aggressively merge similar tones to cut down layer island count",
    settings: { upscale: 3, blur: 1, toneQuantize: 60, toneThreshold: 130 },
  },
  {
    name: "Sharp Lines",
    desc: "Preserve hard edges — good for logos or flat graphics",
    settings: { upscale: 3, blur: 0, toneQuantize: 10, toneThreshold: 190 },
  },
  {
    name: "Max Detail",
    desc: "Upscale only, no smoothing or quantizing",
    settings: { upscale: 4, blur: 0, toneQuantize: 0, toneThreshold: 160 },
  },
];

function Slider({ label, value, min, max, step, onChange, unit = "", description }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
        <span style={{ fontSize: 11, fontFamily: "monospace", color: "#888", letterSpacing: 1 }}>{label}</span>
        <span style={{ fontSize: 11, fontFamily: "monospace", color: ACCENT }}>{value}{unit}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: ACCENT, cursor: "pointer" }} />
      {description && <p style={{ fontSize: 10, color: "#555", margin: "3px 0 0", fontFamily: "monospace" }}>{description}</p>}
    </div>
  );
}

function processImageData(imgEl, settings, log) {
  return new Promise((resolve, reject) => {
    try {
      const { upscale, blur, toneQuantize, toneThreshold } = settings;
      let W = imgEl.naturalWidth * upscale;
      let H = imgEl.naturalHeight * upscale;

      // Cap output size
      if (W > MAX_OUTPUT_PX || H > MAX_OUTPUT_PX) {
        const scale = MAX_OUTPUT_PX / Math.max(W, H);
        W = Math.round(W * scale);
        H = Math.round(H * scale);
        log(`⚠ Output capped to ${W}×${H} to prevent crash`);
      }

      log(`Upscaling to ${W}×${H}...`);
      const c1 = document.createElement("canvas");
      c1.width = W; c1.height = H;
      const ctx1 = c1.getContext("2d");
      ctx1.imageSmoothingEnabled = true;
      ctx1.imageSmoothingQuality = "high";
      ctx1.drawImage(imgEl, 0, 0, W, H);
      let cur = c1;

      if (blur > 0) {
        log(`Applying edge blur (${blur}px)...`);
        const c2 = document.createElement("canvas");
        c2.width = W; c2.height = H;
        const ctx2 = c2.getContext("2d");
        const pad = Math.ceil(blur * 4);
        ctx2.filter = `blur(${blur}px)`;
        ctx2.drawImage(cur, -pad, -pad, W + pad * 2, H + pad * 2);
        cur = c2;
      }

      if (toneQuantize > 0) {
        log(`Quantizing tones (strength ${toneQuantize}%)...`);
        const c3 = document.createElement("canvas");
        c3.width = W; c3.height = H;
        const ctx3 = c3.getContext("2d");
        ctx3.drawImage(cur, 0, 0);
        const id = ctx3.getImageData(0, 0, W, H);
        const d = id.data;
        const steps = Math.max(2, Math.round(16 * (1 - toneQuantize / 100)));
        for (let i = 0; i < d.length; i += 4) {
          for (let c = 0; c < 3; c++) {
            const v = d[i + c];
            if (v >= toneThreshold) {
              const norm = (v - toneThreshold) / (255 - toneThreshold);
              d[i + c] = Math.round(toneThreshold + (Math.round(norm * steps) / steps) * (255 - toneThreshold));
            }
          }
        }
        ctx3.putImageData(id, 0, 0);
        cur = c3;
      }

      log(`Encoding PNG...`);
      const dataURL = cur.toDataURL("image/png");
      const kb = Math.round(dataURL.length * 0.75 / 1024);
      log(`✓ Done — output ~${kb > 1024 ? (kb/1024).toFixed(1)+"MB" : kb+"KB"}`);
      resolve(dataURL);
    } catch (e) {
      reject(e);
    }
  });
}

export default function App() {
  const [imgEl, setImgEl]        = useState(null);
  const [origURL, setOrigURL]    = useState(null);
  const [processed, setProc]     = useState(null);
  const [processing, setProcing] = useState(false);
  const [error, setError]        = useState(null);
  const [dragging, setDragging]  = useState(false);
  const [compare, setCompare]    = useState(false);
  const [info, setInfo]          = useState(null);
  const [logs, setLogs]          = useState([]);
  const [settings, setSettings]  = useState({ upscale: 3, blur: 0.5, toneQuantize: 30, toneThreshold: 160 });
  const [activePreset, setActivePreset] = useState("Balanced");
  const set = (k, v) => { setSettings(s => ({ ...s, [k]: v })); setActivePreset(null); };
  const applyPreset = (preset) => { setSettings(preset.settings); setActivePreset(preset.name); };

  const addLog = useCallback((msg) => {
    setLogs(l => [...l.slice(-6), `${new Date().toLocaleTimeString()} ${msg}`]);
  }, []);

  const loadFile = useCallback((file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError(`Unsupported type: ${file.type || "unknown"}`);
      return;
    }
    setError(null);
    setLogs([]);
    addLog(`Loading ${file.name} (${(file.size/1024).toFixed(0)}KB)...`);
    const reader = new FileReader();
    reader.onload = (e) => {
      const url = e.target.result;
      addLog(`File read OK, creating image...`);
      const img = new Image();
      img.onload = () => {
        addLog(`Image loaded: ${img.naturalWidth}×${img.naturalHeight}px`);
        setImgEl(img); setOrigURL(url);
        setInfo({ name: file.name, w: img.naturalWidth, h: img.naturalHeight });
        setProc(null); setCompare(false);
      };
      img.onerror = (e) => {
        const msg = `Image decode failed: ${e?.message || "unknown error"}`;
        addLog(`✗ ${msg}`);
        setError(msg);
      };
      img.src = url;
    };
    reader.onerror = (e) => {
      const msg = `FileReader failed: ${e?.target?.error?.message || "unknown"}`;
      addLog(`✗ ${msg}`);
      setError(msg);
    };
    reader.readAsDataURL(file);
  }, [addLog]);

  useEffect(() => {
    if (!imgEl) return;
    setProcing(true); setError(null);
    const t = setTimeout(() => {
      processImageData(imgEl, settings, addLog)
        .then(r => { setProc(r); setProcing(false); })
        .catch(e => {
          addLog(`✗ Processing failed: ${e.message}`);
          setError(`Processing failed: ${e.message}`);
          setProcing(false);
        });
    }, 30);
    return () => clearTimeout(t);
  }, [imgEl, settings, addLog]);

  const download = () => {
    if (!processed) return;
    try {
      const a = document.createElement("a");
      a.href = processed;
      a.download = `hf_${settings.upscale}x_q${settings.toneQuantize}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      addLog("Download triggered.");
    } catch(e) {
      setError(`Download failed: ${e.message}`);
    }
  };

  const outW = info ? Math.min(info.w * settings.upscale, MAX_OUTPUT_PX) : 0;
  const outH = info ? Math.min(info.h * settings.upscale, MAX_OUTPUT_PX) : 0;
  const displaySrc = compare ? origURL : (processed || origURL);

  return (
    <div style={{ background: BG, minHeight: "100vh", color: "#eee", fontFamily: "monospace", padding: 20, boxSizing: "border-box" }}>
      <div style={{ marginBottom: 20 }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: ACCENT }}>HueForge </span>
        <span style={{ fontSize: 18, color: "#555" }}>Preprocessor</span>
        <span style={{ fontSize: 10, color: "#333", marginLeft: 10 }}>v6</span>
        <p style={{ fontSize: 10, color: "#444", margin: "3px 0 0" }}>Upscale · Edge smooth · Tone quantize → fewer layer islands</p>
      </div>

      <input id={INPUT_ID} type="file" accept="image/*"
        style={{ position: "fixed", top: -9999, left: -9999, opacity: 0, width: 1, height: 1 }}
        onChange={e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ""; }} />

      <label htmlFor={INPUT_ID}
        onDragOver={e => { e.preventDefault(); e.stopPropagation(); setDragging(true); }}
        onDragEnter={e => { e.preventDefault(); e.stopPropagation(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); e.stopPropagation(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
        style={{
          display: "block", border: `2px dashed ${dragging ? ACCENT : info ? "#2a2a2a" : "#333"}`,
          borderRadius: 8, padding: info ? "12px 16px" : "36px 16px",
          textAlign: "center", cursor: "pointer", marginBottom: 14,
          background: dragging ? "#0a1f0a" : "transparent", transition: "all 0.15s",
          WebkitTapHighlightColor: "transparent", userSelect: "none"
        }}>
        {info
          ? <span style={{ fontSize: 11, color: "#555" }}>📁 {info.name} — click or drop to replace</span>
          : <><div style={{ fontSize: 26, marginBottom: 8 }}>⬆</div>
              <div style={{ color: ACCENT, fontSize: 13, marginBottom: 3 }}>Click or drag image here</div>
              <div style={{ color: "#444", fontSize: 11 }}>PNG · JPG · WEBP</div></>}
      </label>

      {/* Status log */}
      {logs.length > 0 && (
        <div style={{ background: "#0a0a0a", border: `1px solid ${BORDER}`, borderRadius: 6, padding: "8px 12px", marginBottom: 12, fontSize: 10, color: "#555", lineHeight: 1.8 }}>
          {logs.map((l, i) => <div key={i} style={{ color: l.includes("✓") ? ACCENT : l.includes("✗") ? "#ff6666" : l.includes("⚠") ? "#ffaa00" : "#555" }}>{l}</div>)}
        </div>
      )}

      {error && (
        <div style={{ background: "#1a0000", border: "1px solid #440000", borderRadius: 6, padding: "8px 12px", fontSize: 11, color: "#ff6666", marginBottom: 12 }}>
          ⚠ {error}
        </div>
      )}

      {info && (
        <div style={{ display: "grid", gridTemplateColumns: "250px 1fr", gap: 14 }}>
          <div style={{ background: SURFACE, border: `1px solid ${BORDER}`, borderRadius: 8, padding: 16 }}>
            <div style={{ fontSize: 10, color: "#555", letterSpacing: 2, marginBottom: 10 }}>PRESETS</div>
            <div style={{ marginBottom: 16 }}>
              {PRESETS.map(p => (
                <button key={p.name} onClick={() => applyPreset(p)} title={p.desc} style={{
                  display: "block", width: "100%", textAlign: "left", padding: "6px 10px", marginBottom: 4,
                  background: activePreset === p.name ? "#0a1f0a" : "transparent",
                  color: activePreset === p.name ? ACCENT : "#666",
                  border: `1px solid ${activePreset === p.name ? ACCENT : BORDER}`,
                  borderRadius: 5, fontSize: 10, fontFamily: "monospace", cursor: "pointer",
                }}>
                  <div style={{ fontWeight: activePreset === p.name ? 700 : 400 }}>{p.name}</div>
                  <div style={{ fontSize: 9, color: "#444", marginTop: 2 }}>{p.desc}</div>
                </button>
              ))}
            </div>
            <div style={{ fontSize: 10, color: "#555", letterSpacing: 2, marginBottom: 16 }}>SETTINGS</div>
            <Slider label="UPSCALE" value={settings.upscale} min={1} max={4} step={1} unit="x" onChange={v => set("upscale", v)} description="3x recommended for smooth mesh." />
            <Slider label="EDGE BLUR" value={settings.blur} min={0} max={3} step={0.25} unit="px" onChange={v => set("blur", v)} description="Smooths aliased color edges." />
            <div style={{ borderTop: `1px solid ${BORDER}`, margin: "14px 0" }} />
            <div style={{ fontSize: 10, color: "#555", letterSpacing: 2, marginBottom: 14 }}>ISLAND FIX</div>
            <Slider label="QUANTIZE" value={settings.toneQuantize} min={0} max={80} step={5} unit="%" onChange={v => set("toneQuantize", v)} description="Snaps similar light tones together." />
            <Slider label="THRESHOLD" value={settings.toneThreshold} min={100} max={220} step={10} onChange={v => set("toneThreshold", v)} description="Only affect pixels brighter than this." />
            <div style={{ borderTop: `1px solid ${BORDER}`, margin: "14px 0" }} />
            <div style={{ fontSize: 11, color: "#555", lineHeight: 2, marginBottom: 14 }}>
              <div>IN&nbsp; {info.w} × {info.h}px</div>
              <div style={{ color: outW === MAX_OUTPUT_PX ? "#ffaa00" : ACCENT }}>OUT {outW} × {outH}px{outW === MAX_OUTPUT_PX ? " ⚠ capped" : ""}</div>
            </div>
            <button onClick={download} disabled={!processed || processing} style={{ display: "block", width: "100%", padding: "9px 0", marginBottom: 7, background: processed && !processing ? ACCENT : "#1a1a1a", color: processed && !processing ? "#000" : "#444", border: "none", borderRadius: 6, fontSize: 12, fontFamily: "monospace", fontWeight: 700, letterSpacing: 1, cursor: processed && !processing ? "pointer" : "not-allowed" }}>
              {processing ? "PROCESSING..." : "DOWNLOAD PNG"}
            </button>
            <button onClick={() => setCompare(c => !c)} disabled={!processed} style={{ display: "block", width: "100%", padding: "7px 0", marginBottom: 7, background: "transparent", color: compare ? ACCENT : "#555", border: `1px solid ${compare ? ACCENT : BORDER}`, borderRadius: 6, fontSize: 10, fontFamily: "monospace", letterSpacing: 1, cursor: "pointer" }}>
              {compare ? "◀ ORIGINAL" : "COMPARE"}
            </button>
            <button onClick={() => { setImgEl(null); setOrigURL(null); setProc(null); setInfo(null); setError(null); setLogs([]); setActivePreset("Balanced"); setSettings({ upscale: 3, blur: 0.5, toneQuantize: 30, toneThreshold: 160 }); }} style={{ display: "block", width: "100%", padding: "6px 0", background: "transparent", color: "#444", border: `1px solid ${BORDER}`, borderRadius: 6, fontSize: 10, fontFamily: "monospace", cursor: "pointer" }}>
              CLEAR
            </button>
          </div>

          <div>
            <div style={{ fontSize: 10, color: "#444", marginBottom: 8, letterSpacing: 1 }}>
              {processing ? "⟳ PROCESSING..." : compare ? "ORIGINAL" : "PROCESSED"}
            </div>
            <div style={{ position: "relative", borderRadius: 8, overflow: "hidden", border: `1px solid ${BORDER}`, background: "#111" }}>
              {processing && <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.8)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10, fontSize: 12, color: ACCENT }}>PROCESSING...</div>}
              {displaySrc && <img src={displaySrc} alt="preview" style={{ width: "100%", display: "block" }} />}
            </div>
          </div>
        </div>
      )}
      <p style={{ marginTop: 18, fontSize: 10, color: "#222", textAlign: "center" }}>all processing is local · nothing is uploaded</p>
    </div>
  );
}
