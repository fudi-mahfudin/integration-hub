import Link from 'next/link';

/** Placeholder until the Dead-letter screen's ticket (#51). */
export default function DeadLettersPage() {
  return (
    <div className="pad">
      <h2>Dead-letter</h2>
      <p className="mut">
        The grouped dead-letter screen with group and selection replay comes with its own ticket. Until then, dead-lettered cases are in the{' '}
        <Link href="/cases?queue=needs_action">Needs action</Link> queue of the Cases screen.
      </p>
    </div>
  );
}
