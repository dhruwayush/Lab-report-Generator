// Saved jobs, kept as one private file per year in Vercel Blob. The free plan allows about 2,000 writes a month, so the
// page sends changes in batches and each batch is one write per year touched.
const FIRST = 2026;

// disk: { read(name) -> {text, tag} | null, write(name, text, tag | null) -> true, or false if someone else wrote first }
function blobDisk() {
  const { get, put, BlobPreconditionFailedError } = require('@vercel/blob');
  return {
    async read(name) {
      const r = await get(name, { access: 'private', useCache: false });
      // Past about 1 KB the store sends the file compressed and marks its tag weak (W/"..."), but a write only accepts the plain tag.
      return r && r.statusCode === 200 ? { text: await new Response(r.stream).text(), tag: r.blob.etag.replace(/^W\//, '') } : null;
    },
    async write(name, text, tag) {
      try {
        await put(name, text, { access: 'private', contentType: 'application/json', ...(tag ? { allowOverwrite: true, ifMatch: tag } : {}) });
        return true;
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError || (!tag && /already exists/i.test(e.message))) return false;
        throw e;
      }
    },
  };
}
const configured = (env = process.env) => !!(env.BLOB_READ_WRITE_TOKEN || env.BLOB_STORE_ID);

// Years a page has to ask for. Jobs from before online saving have no year in their id and go in "old".
const years = (now = new Date()) => ['old', ...Array.from({ length: now.getFullYear() - FIRST + 1 }, (_, i) => String(FIRST + i))];
const yearOf = id => { const y = /^(20\d\d)-/.exec(id)?.[1]; return y && years().includes(y) ? y : 'old'; };
const file = year => `jobs/${year}.json`;

async function load(disk, year) {
  const f = await disk.read(file(year));
  return { jobs: f ? JSON.parse(f.text) : {}, tag: f ? f.tag : null };
}
const list = async (disk, year) => (await load(disk, year)).jobs;

const valid = c => c && typeof c.id === 'string' && /^[A-Za-z0-9][\w-]{3,39}$/.test(c.id) && Number.isInteger(c.rev) &&
  (c.body === null || (typeof c.body === 'object' && Array.isArray(c.body.reports) && JSON.stringify(c.body).length < 300000));

// changes: [{id, rev, body}], where rev is the version the page started from and body null means delete.
// Answers [{id, rev}] or [{id, rev, conflict: true, body}] when another device changed the job in between.
async function save(disk, changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length > 200 || !changes.every(valid)) return null;
  const out = [];
  for (const year of new Set(changes.map(c => yearOf(c.id)))) out.push(...await saveYear(disk, year, changes.filter(c => yearOf(c.id) === year)));
  return out;
}
async function saveYear(disk, year, changes) {
  for (let turn = 0; turn < 6; turn++) {
    const { jobs, tag } = await load(disk, year); let dirty = false;
    const out = changes.map(({ id, rev, body }) => {
      const was = Object.hasOwn(jobs, id) ? jobs[id] : { rev: 0, body: null };
      if (JSON.stringify(was.body) === JSON.stringify(body)) return { id, rev: was.rev }; // already saved; its answer got lost
      // A later draft from the same browser simply replaces its own earlier one
      const own = was.body && body && was.body.by && was.body.by === body.by && was.body.updated <= body.updated;
      if (was.rev !== rev && !own) return { id, rev: was.rev, conflict: true, body: was.body };
      jobs[id] = { rev: was.rev + 1, body }; dirty = true;
      return { id, rev: was.rev + 1 };
    });
    if (!dirty || await disk.write(file(year), JSON.stringify(jobs), tag)) return out;
    await new Promise(ok => setTimeout(ok, 50 + Math.random() * 200));
  }
  throw new Error('The jobs file kept changing');
}

module.exports = { blobDisk, configured, years, yearOf, list, save };
