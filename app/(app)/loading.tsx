// Sits inside the staff shell, so the sidebar stays usable; only the main column is a placeholder.
export default function Loading() {
  return (
    <div className="skel" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div className="head" aria-hidden="true"><span className="skel-line" style={{ width: 180, height: 22 }} /></div>
      <div className="grid g4" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <div className="card" key={i}><span className="skel-line" style={{ width: '50%' }} /><span className="skel-line" style={{ width: 56, height: 24, marginTop: 10 }} /></div>)}
      </div>
      <div className="card" aria-hidden="true">
        {[90, 70, 82, 60, 76].map((w, i) => <span className="skel-line" key={i} style={{ width: `${w}%`, marginTop: i ? 14 : 0 }} />)}
      </div>
    </div>
  );
}
