import { useEffect } from 'react'
import { usePlaybackStore } from '../store/playbackStore'
import { useAudioAnalysisStore } from '../store/audioAnalysisStore'

/**
 * Decodes the loaded video's audio track into raw PCM once, off the main
 * render path, whenever a new video is loaded. The spectrogram and
 * oscillogram panes both read the shared result instead of each fetching
 * and decoding the (often huge) file themselves.
 */
export function useAudioDecoder() {
  const videoUrl = usePlaybackStore((state) => state.videoUrl)

  useEffect(() => {
    const { setDecoding, setReady, setError, reset } = useAudioAnalysisStore.getState()

    if (!videoUrl) {
      reset()
      return
    }

    let cancelled = false
    setDecoding()

    void (async () => {
      const response = await fetch(videoUrl)
      const arrayBuffer = await response.arrayBuffer()
      const audioContext = new AudioContext()
      try {
        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer)
        if (cancelled) return
        const channelData = Array.from({ length: audioBuffer.numberOfChannels }, (_, channel) =>
          audioBuffer.getChannelData(channel),
        )
        setReady(channelData, audioBuffer.duration, audioBuffer.sampleRate)
      } finally {
        void audioContext.close()
      }
    })().catch((error: unknown) => {
      if (!cancelled) setError(error instanceof Error ? error.message : 'Failed to decode audio')
    })

    return () => {
      cancelled = true
    }
  }, [videoUrl])
}
