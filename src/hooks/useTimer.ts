import { useEffect, useState } from 'react';

export function remainingSeconds(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export interface ClockSample {
  offset: number;
  latency: number;
}

// Use the shortest round trip of this visit to estimate the clock offset.
// A slow start response must not add its download time to the player's clock.
export function sampleClock(
  previous: ClockSample | null,
  sent: number,
  received: number,
  serverTime: string,
): ClockSample {
  const latency = received - sent;
  if (previous && previous.latency <= latency) return previous;
  return { latency, offset: Date.parse(serverTime) - (sent + received) / 2 };
}

export function useTimer(localDeadline: number): number {
  const [seconds, setSeconds] = useState(() => remainingSeconds(localDeadline, performance.now()));
  useEffect(() => {
    const update = () => setSeconds(remainingSeconds(localDeadline, performance.now()));
    update();
    const interval = window.setInterval(update, 100);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [localDeadline]);
  return seconds;
}
