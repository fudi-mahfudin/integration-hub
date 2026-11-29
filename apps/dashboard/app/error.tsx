'use client';

/** Shown when a screen could not be read, typically because the hub did not answer. */
export default function ScreenError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="pad">
      <h2>This screen could not be read</h2>
      <p className="err">{error.message}</p>
      <button type="button" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
