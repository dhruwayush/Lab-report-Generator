// What the page needs from outside itself: reading files with Gemini (through our own server), saving PDFs, keeping jobs.
{
  const JOBS = 'lab-jobs';
  const base64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });

  window.Platform = {
    // Resolves with {answer, model, backup}; rejects with {code}
    async read(prompt, images, signal) {
      const body = JSON.stringify({ prompt, images: await Promise.all(images.map(base64)) });
      let res;
      try { res = await fetch('/api/read', { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body }); }
      catch (e) { throw { code: signal.aborted ? 'cancelled' : 'offline' }; }
      const out = await res.json().catch(() => null);
      if (signal.aborted) throw { code: 'cancelled' };
      if (!res.ok || !out || !('answer' in out)) throw { code: out?.code || (res.status === 413 ? 'too_large' : 'failed') };
      return out;
    },

    savePdf(blob, filename) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },

    // Jobs live in this browser only. Each call re-reads storage so two open tabs do not wipe each other's jobs.
    jobs: {
      all() { const m = JSON.parse(localStorage.getItem(JOBS) || '{}'); return Object.keys(m).map(id => ({ ...m[id], id })); },
      put(id, body) { const m = JSON.parse(localStorage.getItem(JOBS) || '{}'); m[id] = body; localStorage.setItem(JOBS, JSON.stringify(m)); },
      remove(id) { const m = JSON.parse(localStorage.getItem(JOBS) || '{}'); delete m[id]; localStorage.setItem(JOBS, JSON.stringify(m)); },
    },
  };
}
