// A tiny in-memory stand-in for RTCPeerConnection / RTCDataChannel, enough for net.js's p2p transports:
// createDataChannel -> negotiationneeded -> setLocalDescription() (implicit offer/answer) -> SDP carries a token ->
// the answer links the two ends; data channels made by the offerer appear on the answerer (ondatachannel), messages
// are delivered asynchronously, close() closes both ends. ICE: one fake candidate per description.
const registry = new Map(); let seq = 0;
const later = fn => setTimeout(fn, 1);

class FakeDC {
  constructor(label, opts, pc) { this.label = label; this.opts = opts || {}; this.readyState = 'connecting'; this.bufferedAmount = 0; this.pc = pc; this.twin = null; this.onopen = this.onmessage = this.onclose = null; }
  send(d) { if (this.readyState !== 'open') throw new Error('InvalidStateError: not open'); const t = this.twin; later(() => { if (t.readyState === 'open') t.onmessage?.({ data: d }); }); }
  close() { if (this.readyState === 'closed') return; this.readyState = 'closed'; later(() => this.onclose?.()); if (this.twin && this.twin.readyState !== 'closed') this.twin.close(); }
  _open() { this.readyState = 'open'; later(() => this.onopen?.()); }
}
export class FakePC {
  constructor() { this.id = ++seq; this.signalingState = 'stable'; this.connectionState = 'new'; this.localDescription = null; this.remoteDescription = null; this.channels = []; this.peer = null; this._neg = false; this.closed = false; this.senders = []; }
  createDataChannel(label, opts) { const ch = new FakeDC(label, opts, this); this.channels.push(ch); this._needNeg(); return ch; }
  addTrack(track) { const s = { track, replaceTrack: async t => { s.track = t; } }; this.senders.push(s); this._needNeg(); return s; }
  removeTrack(s) { this.senders = this.senders.filter(x => x !== s); }
  getTransceivers() { return []; }
  _needNeg() { if (this._neg) return; this._neg = true; later(() => { this._neg = false; this.onnegotiationneeded?.(); }); }
  async setLocalDescription(d) {
    if (!d) d = this.signalingState === 'have-remote-offer' ? { type: 'answer' } : { type: 'offer' };
    const desc = { type: d.type, sdp: d.sdp || `fake ${d.type} pc=${this.id} ch=${this.channels.map(c => c.label).join(',')}` };
    this.localDescription = { ...desc, toJSON() { return { type: desc.type, sdp: desc.sdp }; } };
    registry.set(this.id, this);
    this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    later(() => { this.onicecandidate?.({ candidate: { candidate: 'candidate:fake ' + this.id, sdpMid: '0', sdpMLineIndex: 0, toJSON() { return { candidate: this.candidate, sdpMid: '0', sdpMLineIndex: 0 }; } } }); this.onicecandidate?.({ candidate: null }); });
    if (desc.type === 'answer') this._link();
  }
  async setRemoteDescription(d) {
    const otherId = +/pc=(\d+)/.exec(d.sdp)[1]; this.peer = registry.get(otherId); this.remoteDescription = d;
    if (d.type === 'offer') this.signalingState = 'have-remote-offer';
    else { this.signalingState = 'stable'; }
  }
  async addIceCandidate(c) { if (!this.remoteDescription) throw new Error('no remote description'); this._ice = (this._ice || 0) + 1; }
  _link() { // the answerer has both descriptions: connect the offerer's channels to new twins here
    const off = this.peer; if (!off || this.closed) return;
    off.peer = this;
    for (const ch of off.channels) if (!ch.twin) {
      const tw = new FakeDC(ch.label, ch.opts, this); tw.twin = ch; ch.twin = tw; this.channels.push(tw);
      later(() => { this.ondatachannel?.({ channel: tw }); ch._open(); tw._open(); });
    }
    for (const pc of [this, off]) if (pc.connectionState !== 'connected') { pc.connectionState = 'connected'; later(() => pc.onconnectionstatechange?.()); }
  }
  close() { if (this.closed) return; this.closed = true; this.connectionState = 'closed'; for (const ch of this.channels) ch.close(); const p = this.peer; if (p && !p.closed) later(() => { p.connectionState = 'failed'; p.onconnectionstatechange?.(); }); }
}
