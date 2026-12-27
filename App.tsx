import { useEffect, useRef, useState } from 'react'
import { Facing, openCamera, takeStill } from './camera'
import { LOOKS } from './filters'
import { Renderer, fit } from './gl'
import { savePhoto, share } from './store'

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const renderer = useRef<Renderer | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const facing = useRef<Facing>('environment')
  const busy = useRef(false)
  const lost = useRef(false)
  const request = useRef(0)
  const [live, setLive] = useState(false)
  const [message, setMessage] = useState('')
  const [shot, setShot] = useState<{ blob: Blob; url: string; info: string } | null>(null)

  const [look, setLook] = useState(0)
  const [amount, setAmount] = useState(100)
  useEffect(() => { renderer.current?.setLook(LOOKS[look], amount / 100) }, [look, amount, live])

  const stop = () => stream.current?.getTracks().forEach(t => t.stop())

  async function start(next: Facing = facing.current) {
    const id = ++request.current
    setMessage('')
    try {
      renderer.current ??= new Renderer(canvas.current!)
      stop()
      const s = await openCamera(next)
      if (id !== request.current) return s.getTracks().forEach(t => t.stop())
      stream.current = s
      facing.current = next
      const track = s.getVideoTracks()[0]
      track.onended = () => { setLive(false); setMessage('Fotocamera interrotta.') }
      video.current!.srcObject = s
      await video.current!.play()
      setLive(true)
    } catch (e) {
      if (id !== request.current) return
      stop(); setLive(false); setMessage((e as Error).message)
    }
  }

  const mirrored = () => stream.current?.getVideoTracks()[0]?.getSettings().facingMode === 'user'

  useEffect(() => {
    const cv = canvas.current!
    let raf = 0, last = -1
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const v = video.current!, r = renderer.current
      if (!r || busy.current || lost.current || v.readyState < 2 || v.currentTime === last) return
      last = v.currentTime
      // anteprima limitata a 1920 px per restare fluida
      const [w, h] = fit(v.videoWidth, v.videoHeight, Math.min(1920, r.maxSize))
      r.draw(v, w, h, mirrored())
    }
    loop()
    const onLost = (e: Event) => { e.preventDefault(); lost.current = true; setMessage('Grafica interrotta, ripristino in corso…') }
    const onRestored = () => {
      try { renderer.current?.init(); lost.current = false; last = -1; setMessage('') }
      catch (e) { setMessage((e as Error).message) }
    }
    const onVisible = () => {
      if (document.hidden || !stream.current) return
      const t = stream.current.getVideoTracks()[0]
      if (t.readyState === 'ended' || t.muted) start()
      else video.current!.play().catch(() => start())
    }
    cv.addEventListener('webglcontextlost', onLost)
    cv.addEventListener('webglcontextrestored', onRestored)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelAnimationFrame(raf); stop()
      cv.removeEventListener('webglcontextlost', onLost)
      cv.removeEventListener('webglcontextrestored', onRestored)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  async function shoot() {
    const r = renderer.current, v = video.current!
    if (!r || busy.current || lost.current || !v.videoWidth) return
    busy.current = true
    navigator.vibrate?.(30)
    let still: ImageBitmap | null = null
    let scaled: HTMLCanvasElement | null = null
    try {
      const mirror = mirrored()
      still = await takeStill(stream.current!.getVideoTracks()[0])
      const source = still ?? v
      const sw = still ? still.width : v.videoWidth, sh = still ? still.height : v.videoHeight
      let [w, h] = fit(sw, sh, r.maxSize)
      let input: ImageBitmap | HTMLVideoElement | HTMLCanvasElement = source
      if (w !== sw || h !== sh) {
        scaled = document.createElement('canvas'); scaled.width = w; scaled.height = h
        scaled.getContext('2d')!.drawImage(source, 0, 0, w, h)
        input = scaled
      }
      let [rw, rh] = r.draw(input, w, h, mirror)
      if (rw !== w || rh !== h) {
        // il browser ha ridotto il buffer: ridisegna senza deformare
        const k = Math.min(rw / w, rh / h)
        ;[rw, rh] = r.draw(input, Math.floor(w * k), Math.floor(h * k), mirror)
      }
      // toBlob va chiamato subito, nello stesso task del disegno
      const blob = await new Promise<Blob>((ok, no) =>
        canvas.current!.toBlob(b => (b ? ok(b) : no(new Error('Salvataggio JPEG fallito.'))), 'image/jpeg', 0.95))
      let info = `${rw}×${rh} (${(rw * rh / 1e6).toFixed(1)} MP), ${LOOKS[look].name}`
      try { await savePhoto(blob) } catch { info += '. Non salvata in galleria: usa Salva.' }
      setShot({ blob, url: URL.createObjectURL(blob), info })
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      still?.close()
      if (scaled) scaled.width = scaled.height = 0
      busy.current = false
    }
  }

  const close = () => { if (shot) URL.revokeObjectURL(shot.url); setShot(null) }

  return (
    <main>
      <canvas ref={canvas} />
      <video ref={video} playsInline muted autoPlay />
      {message && <p role="alert">{message}</p>}
      {!live ? (
        <button className="start" onClick={() => start()}>Avvia fotocamera</button>
      ) : (
        <nav>
          <div className="looks">
            {LOOKS.map((l, i) => <button key={l.name} aria-pressed={i === look} onClick={() => setLook(i)}>{l.name}</button>)}
          </div>
          {look > 0 && <input type="range" min="0" max="100" value={amount} aria-label="Intensità del filtro" onChange={e => setAmount(+e.target.value)} />}
          <span />
          <button className="shutter" aria-label="Scatta" onClick={shoot} />
          <button onClick={() => start(facing.current === 'user' ? 'environment' : 'user')}>Gira</button>
        </nav>
      )}
      {shot && (
        <section>
          <img src={shot.url} alt="Ultimo scatto" />
          <small>{shot.info}</small>
          <div>
            <button onClick={close}>Chiudi</button>
            <button onClick={() => share(shot.blob)}>Salva o condividi</button>
          </div>
        </section>
      )}
    </main>
  )
}
