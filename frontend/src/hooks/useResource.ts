import { useEffect, useState } from 'react';

export function useResource<T>(load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let active = true;
    setState({});
    load().then(
      data => { if (active) setState({ data }); },
      error => { if (active) setState({ error: error.message || 'Could not load data.' }); },
    );
    return () => { active = false; };
  }, [load, attempt]);
  return { ...state, retry: () => setAttempt(n => n + 1) };
}
