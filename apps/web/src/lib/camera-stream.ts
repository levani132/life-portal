/**
 * One camera (and microphone) stream for the whole session.
 *
 * Putting the camera away stops it at once, in a browser as in the app (owner, 2026-12-07): the
 * indicator goes off and nothing is kept running, and the next open starts the real camera again.
 * A browser may ask for permission again then (iOS Safari does, once no capture is live); the
 * native apps, which the system asks once, are where people take photos every day now. Flipping
 * cameras still asks for the new one while the old is live, which iOS answers without a prompt.
 * (Before, a browser only disabled the tracks and stopped them after 10 idle minutes.)
 */
type Facing = 'environment' | 'user';

let video: { stream: MediaStream; facing: Facing } | null = null;
let microphone: MediaStreamTrack | null = null;

const live = (stream: MediaStream) =>
  stream.getVideoTracks().some((track) => track.readyState === 'live');

function stopAll() {
  video?.stream.getTracks().forEach((track) => track.stop());
  video = null;
  microphone?.stop();
  microphone = null;
}

/** The camera facing this way, live and enabled. */
export async function acquireCamera(facing: Facing): Promise<MediaStream> {
  if (video && video.facing === facing && live(video.stream)) {
    video.stream.getTracks().forEach((track) => (track.enabled = true));
    return video.stream;
  }
  const previous = video;
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
    audio: false,
  });
  // Stopped only now, so the new request was made while a capture was still running.
  previous?.stream.getTracks().forEach((track) => track.stop());
  video = { stream, facing };
  return stream;
}

/** The camera is out of sight: stop it (and the microphone), so nothing stays running. */
export function releaseCamera() {
  stopAll();
}

/** The microphone for a recording, asked for once per session. Null when it was refused. */
export async function acquireMicrophone(): Promise<MediaStreamTrack | null> {
  if (microphone?.readyState === 'live') {
    microphone.enabled = true;
    return microphone;
  }
  microphone = await navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((media) => media.getAudioTracks()[0] ?? null)
    .catch(() => null);
  return microphone;
}

/** Between recordings the microphone is stopped, which turns the indicator off. */
export function muteMicrophone() {
  microphone?.stop();
  microphone = null;
}
