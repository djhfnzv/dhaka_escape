// headtrack.js: look around by moving your head in front of the webcam (like TrackIR), on and off with K.
//
// Google MediaPipe Face Landmarker (tasks-vision, WebAssembly) runs in this browser tab: the camera picture never leaves
// the computer. The library (~0.3 MB + wasm) and the face model (3.7 MB) load from public CDNs the first time it is
// switched on. The head's rotation becomes extra camera yaw / pitch (amplified, so a small turn looks a long way), and
// sideways / up-down head movement becomes a small lean. Movement and aiming still follow the mouse or stick.
//
// const ht = createHeadTrack({ onStatus(key, vars) })    key: 'loading' | 'on' | 'off' | 'noface' | 'face' | 'error' | 'denied'
// ht.toggle(), ht.enable(), ht.disable(), ht.recenter(), ht.flip() (reverse the direction if it feels mirrored)
// ht.update(nowMs)  once per frame; returns ht.pose { yaw, pitch, roll, x, y, active } (radians / metres, smoothed, centred)
// ht.enabled

const TV = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export function createHeadTrack({ onStatus } = {}) {
  let enabled = false, starting = false, landmarker = null, video = null, stream = null, preview = null;
  let lastVideoTime = -1, lastDetect = 0, centre = null, calib = [], lostAt = 0, faceSeen = false, sign = 1;
  try { sign = localStorage.getItem('nishiHeadFlip') === '1' ? -1 : 1; } catch { /* default */ }
  const raw = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0 };
  const pose = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, active: false };
  const GAIN = { yaw: 2.3, pitch: 1.7 }, LIMIT = { yaw: 1.75, pitch: 0.9 }, DEAD = 0.025; // radians

  async function loadLandmarker() {
    const vision = await import(`${TV}/vision_bundle.mjs`);
    const files = await vision.FilesetResolver.forVisionTasks(`${TV}/wasm`);
    const opts = delegate => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true, outputFaceBlendshapes: false });
    try { return await vision.FaceLandmarker.createFromOptions(files, opts('GPU')); } catch { return vision.FaceLandmarker.createFromOptions(files, opts('CPU')); }
  }

  function showPreview(on) {
    if (!preview) {
      preview = document.createElement('video'); preview.muted = true; preview.playsInline = true;
      Object.assign(preview.style, { position: 'fixed', left: '14px', bottom: '150px', width: '128px', height: '96px', objectFit: 'cover', transform: 'scaleX(-1)', borderRadius: '10px', border: '2px solid #f5b041', zIndex: 20, opacity: 0.85, pointerEvents: 'none' });
      document.body.append(preview);
    }
    preview.srcObject = on ? stream : null; preview.style.display = on ? 'block' : 'none'; if (on) preview.play().catch(() => {});
  }

  async function enable() {
    if (enabled || starting) return; starting = true; onStatus?.('loading');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no camera API'), { name: 'NotSupported' });
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 }, facingMode: 'user' }, audio: false });
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = stream; await video.play();
      landmarker = landmarker || await loadLandmarker();
      enabled = true; centre = null; calib = []; faceSeen = false; lostAt = performance.now();
      showPreview(true); setTimeout(() => { if (enabled && faceSeen) showPreview(false); }, 5000);
      onStatus?.('on');
    } catch (e) {
      stopStream(); onStatus?.(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'error', { msg: String(e && e.message || e) });
    } finally { starting = false; }
  }
  function stopStream() { if (stream) for (const tr of stream.getTracks()) tr.stop(); stream = null; video = null; if (preview) showPreview(false); }
  function disable() { if (!enabled) return; enabled = false; stopStream(); Object.assign(pose, { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, active: false }); onStatus?.('off'); }
  const toggle = () => (enabled ? disable() : enable());
  const recenter = () => { centre = null; calib = []; };
  function flip() { sign = -sign; try { localStorage.setItem('nishiHeadFlip', sign < 0 ? '1' : '0'); } catch { /* not saved */ } }

  // the 4x4 facial transformation matrix (column-major): head rotation and position (cm) relative to the camera
  function read(m) {
    const d = m.data;
    raw.yaw = Math.atan2(d[8], d[10]); raw.pitch = Math.asin(Math.max(-1, Math.min(1, -d[9]))); raw.roll = Math.atan2(d[1], d[5]);
    raw.x = d[12] / 100; raw.y = d[13] / 100;
  }

  function update(now) {
    if (!enabled || !video || !landmarker) { pose.active = false; return pose; }
    if (now - lastDetect >= 30 && video.readyState >= 2 && video.currentTime !== lastVideoTime) { // ~30 Hz
      lastDetect = now; lastVideoTime = video.currentTime;
      let res = null; try { res = landmarker.detectForVideo(video, now); } catch { res = null; }
      const m = res && res.facialTransformationMatrixes && res.facialTransformationMatrixes[0];
      if (m) {
        read(m); lostAt = now;
        if (!faceSeen) { faceSeen = true; onStatus?.('face'); }
        if (!centre) { calib.push({ ...raw }); if (calib.length >= 12) { centre = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0 }; for (const c of calib) for (const k in centre) centre[k] += c[k] / calib.length; } }
      } else if (faceSeen && now - lostAt > 1500) { faceSeen = false; onStatus?.('noface'); showPreview(true); }
    }
    const live = faceSeen && centre;
    const k = live ? 0.35 : 0.08; // smoothing; drift back to centre when the face is lost
    const shape = (v, g, lim) => { const a = Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) * g; return Math.max(-lim, Math.min(lim, a)); };
    const ty = live ? sign * shape(raw.yaw - centre.yaw, GAIN.yaw, LIMIT.yaw) : 0;
    const tp = live ? shape(raw.pitch - centre.pitch, GAIN.pitch, LIMIT.pitch) : 0;
    const tx = live ? Math.max(-0.4, Math.min(0.4, sign * (raw.x - centre.x) * 2.2)) : 0;
    const tyy = live ? Math.max(-0.25, Math.min(0.25, (raw.y - centre.y) * 1.8)) : 0;
    pose.yaw += (ty - pose.yaw) * k; pose.pitch += (tp - pose.pitch) * k; pose.x += (tx - pose.x) * k; pose.y += (tyy - pose.y) * k;
    pose.roll += ((live ? sign * (raw.roll - centre.roll) * 0.5 : 0) - pose.roll) * k;
    pose.active = true;
    return pose;
  }

  return { enable, disable, toggle, recenter, flip, update, pose, get enabled() { return enabled; }, get starting() { return starting; } };
}
