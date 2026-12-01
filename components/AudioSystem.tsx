import React, { useEffect, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { AudioListener, AudioLoader, PositionalAudio } from 'three';

interface AudioSystemProps {
  isWon: boolean;
}

// Served from /public (copied into the build output as-is)
const MUSIC_URL = `${import.meta.env.BASE_URL}music/hanuka.mp3`;

/** Simple synth chord, used if the music file cannot be loaded. */
const createFallbackBuffer = (ctx: BaseAudioContext): AudioBuffer => {
  const sampleRate = ctx.sampleRate;
  const frameCount = Math.floor(sampleRate * 2.0);
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i++) {
    const t = i / sampleRate;
    data[i] =
      Math.sin(t * 261.63 * 2 * Math.PI) * 0.2 +
      Math.sin(t * 329.63 * 2 * Math.PI) * 0.2 +
      Math.sin(t * 392.0 * 2 * Math.PI) * 0.2 +
      Math.sin(t * 5.0 * 2 * Math.PI) * 0.4;
  }
  return buffer;
};

export const AudioSystem: React.FC<AudioSystemProps> = ({ isWon }) => {
  const camera = useThree((state) => state.camera);
  const sound = useRef<PositionalAudio>(null!);
  // Lazy initializer: creating an AudioListener allocates Web Audio nodes, so do it once.
  const [listener] = useState(() => new AudioListener());
  const bufferRef = useRef<AudioBuffer | null>(null);

  useEffect(() => {
    // Attach the listener to the camera so audio can be heard
    camera.add(listener);
    return () => {
      camera.remove(listener);
    };
  }, [camera, listener]);

  useEffect(() => {
    let cancelled = false;
    const audio = sound.current;
    if (!audio) return;

    if (!isWon) {
      if (audio.isPlaying) audio.stop();
      return;
    }

    const play = (buffer: AudioBuffer) => {
      if (cancelled || !sound.current) return;
      bufferRef.current = buffer;
      const a = sound.current;
      if (a.isPlaying) a.stop();
      a.setBuffer(buffer);
      a.setRefDistance(20);
      a.setLoop(true);
      a.setVolume(0.8);
      // The context may have been created suspended (autoplay policy); the page has had a
      // user gesture (the Start button), so resuming is allowed.
      const ctx = listener.context;
      const start = () => {
        if (!cancelled && !a.isPlaying) a.play();
      };
      if (ctx.state === 'suspended') {
        ctx.resume().then(start, start);
      } else {
        start();
      }
    };

    if (bufferRef.current) {
      play(bufferRef.current);
    } else {
      new AudioLoader().load(MUSIC_URL, play, undefined, () => {
        console.warn(`${MUSIC_URL} could not be loaded. Using fallback sound.`);
        play(createFallbackBuffer(listener.context));
      });
    }

    return () => {
      cancelled = true;
    };
  }, [isWon, listener]);

  // Stop music when the scene unmounts
  useEffect(
    () => () => {
      if (sound.current?.isPlaying) sound.current.stop();
    },
    [],
  );

  return <positionalAudio ref={sound} args={[listener]} />;
};
