export type Facing = 'user' | 'environment'

export async function openCamera(facing: Facing) {
  if (!window.isSecureContext) throw new Error('Serve una pagina HTTPS per usare la fotocamera.')
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Browser non compatibile: usa Safari o Chrome aggiornati.')
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 4032 }, height: { ideal: 3024 }, frameRate: { ideal: 30 } },
    })
  } catch (e) {
    const name = (e as DOMException).name
    if (name === 'NotAllowedError') throw new Error('Permesso negato. Consenti la fotocamera nelle impostazioni del sito, poi riprova.')
    if (name === 'NotFoundError') throw new Error('Nessuna fotocamera trovata.')
    if (name === 'NotReadableError') throw new Error("La fotocamera è usata da un'altra app. Chiudila e riprova.")
    throw new Error('Impossibile avviare la fotocamera (' + name + ').')
  }
}

/** Foto a piena risoluzione dove esiste ImageCapture (Chrome Android), altrimenti null. */
export async function takeStill(track: MediaStreamTrack): Promise<ImageBitmap | null> {
  const IC = (window as any).ImageCapture
  if (!IC) return null
  try {
    const capture = new IC(track)
    const blob = await Promise.race<Blob>([
      (async () => {
        const caps = await capture.getPhotoCapabilities()
        return capture.takePhoto({ imageWidth: caps.imageWidth?.max, imageHeight: caps.imageHeight?.max })
      })(),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 4000)),
    ])
    return await createImageBitmap(blob)
  } catch { return null }
}
