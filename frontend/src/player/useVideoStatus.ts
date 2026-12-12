import { useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';
import type { Video } from '../../../contract/types';
import { getVideo } from '../api';

export function useVideoStatus(initial: Video) {
  const focused = useIsFocused();
  const [video, setVideo] = useState(initial);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!focused || video.status !== 'processing' || error) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const next = await getVideo(video.id);
        if (active) setVideo(next);
      } catch {
        if (active) setError('Couldn’t check processing status.');
      }
    }, 3000);
    return () => { active = false; clearTimeout(timer); };
  }, [focused, video, error]);

  return { video, error, retry: () => setError('') };
}
