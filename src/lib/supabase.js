import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * True only when real credentials are present. Every Supabase-backed helper
 * checks this first and skips straight to its local/mock fallback when it's
 * false — so the prototype (running with no .env, no network, or a paused
 * Supabase project) never depends on reaching the database to be usable.
 */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// createClient() throws synchronously if the URL is missing/invalid, which
// would crash the whole app at import time. Fall back to harmless placeholder
// values so construction always succeeds — isSupabaseConfigured gates every
// actual use of this client.
export const supabase = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'placeholder-anon-key',
);

/**
 * Upload an item's photos to the `item-photos` storage bucket and return the
 * full list of photo URLs for the item (already-saved URLs + newly uploaded).
 *
 * photos: [{ file: File | null, url: string }] — entries with file: null are
 * existing saved photos and are kept as-is; entries with a File are uploaded.
 * Upload failures (including no Supabase/no network) are skipped per-photo so
 * saving never blocks or throws — already-saved URLs still come back.
 */
export async function uploadItemPhotos(itemId, photos) {
  const urls = [];
  for (const [i, p] of photos.entries()) {
    if (!p.file) { urls.push(p.url); continue; }
    if (!isSupabaseConfigured) continue; // nothing to upload to — skip, keep local preview only
    try {
      const ext = (p.file.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `${itemId}/${Date.now()}-${i}.${ext}`;
      const { error } = await supabase.storage.from('item-photos').upload(path, p.file, { contentType: p.file.type });
      if (!error) {
        const { data } = supabase.storage.from('item-photos').getPublicUrl(path);
        if (data?.publicUrl) urls.push(data.publicUrl);
      }
    } catch { /* network unreachable — skip this photo, keep going */ }
  }
  return urls;
}

// Mock sign-in for prototype testing
export async function mockSignIn(email, password) {
  await new Promise(r => setTimeout(r, 600));
  if (!email || !password) throw new Error('Email and password are required.');
  if (password.length < 4) throw new Error('Invalid credentials.');
  return { user: { email, id: 'mock-user-id' } };
}

/**
 * Local fallback for the `donors` table, used when Supabase is unreachable
 * (e.g. the backend project is paused) so the prototype stays usable without
 * a live database. Data persists in localStorage for the browser session.
 */
const DONORS_STORAGE_KEY = 'rr_mock_donors';

const SEED_DONORS = [
  { id: '1',  name: 'LaMay Property Development', donation_number: '96986',  type: 'Pick Up',  status: 'Scheduled', items_count: 0,  created_at: '07/03/2026', is_org: true  },
  { id: '2',  name: 'Anonymous',                   donation_number: '041156', type: 'Drop Off', status: 'Completed', items_count: 6,  created_at: '06/31/2026', is_org: false },
  { id: '3',  name: 'John Williams',               donation_number: '088842', type: 'Pick Up',  status: 'Scheduled', items_count: 4,  created_at: '06/27/2026', is_org: false },
  { id: '4',  name: 'Anonymous',                   donation_number: '041157', type: 'Drop Off', status: 'Completed', items_count: 3,  created_at: '06/25/2026', is_org: false },
  { id: '5',  name: 'Pittsburgh Plate Glass',      donation_number: '072341', type: 'Pick Up',  status: 'Scheduled', items_count: 12, created_at: '06/24/2026', is_org: true  },
  { id: '6',  name: 'Sandra Kowalski',             donation_number: '055209', type: 'Drop Off', status: 'Completed', items_count: 2,  created_at: '06/22/2026', is_org: false },
  { id: '7',  name: 'Allegheny County Housing',    donation_number: '031874', type: 'Pick Up',  status: 'Scheduled', items_count: 8,  created_at: '06/20/2026', is_org: true  },
  { id: '8',  name: 'Anonymous',                   donation_number: '041158', type: 'Drop Off', status: 'Completed', items_count: 1,  created_at: '06/18/2026', is_org: false },
  { id: '9',  name: 'Bridges Community Church',    donation_number: '019203', type: 'Pick Up',  status: 'Scheduled', items_count: 5,  created_at: '06/15/2026', is_org: true  },
  { id: '10', name: 'Marcus Reeves',               donation_number: '062990', type: 'Drop Off', status: 'Completed', items_count: 7,  created_at: '06/12/2026', is_org: false },
];

function loadLocalDonors() {
  try {
    const raw = localStorage.getItem(DONORS_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* localStorage unavailable — fall through to seed */ }
  saveLocalDonors(SEED_DONORS);
  return SEED_DONORS;
}

function saveLocalDonors(list) {
  try { localStorage.setItem(DONORS_STORAGE_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

function toDonorRow(d) {
  return {
    id: d.id,
    name: d.name,
    donation_number: d.donation_number,
    type: d.type,
    status: d.status,
    is_org: d.is_org,
    created_at: d.created_at,
    items: [{ count: d.items_count }],
  };
}

function localDonorsSortedDesc() {
  return [...loadLocalDonors()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

/** Fetches donors from Supabase, falling back to the local mock store on failure. */
export async function fetchDonors() {
  if (!isSupabaseConfigured) {
    return { data: localDonorsSortedDesc().map(toDonorRow), mocked: true };
  }
  try {
    const { data, error } = await supabase
      .from('donors')
      .select('*, items(count)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return { data, mocked: false };
  } catch {
    return { data: localDonorsSortedDesc().map(toDonorRow), mocked: true };
  }
}

/** Creates a donor in Supabase, falling back to the local mock store on failure. */
export async function createDonor(donationNumber) {
  if (!isSupabaseConfigured) {
    return createLocalDonor(donationNumber);
  }
  try {
    const { data, error } = await supabase
      .from('donors')
      .insert({ donation_number: donationNumber, type: 'Drop Off' })
      .select()
      .single();
    if (error) throw error;
    return { data, mocked: false };
  } catch {
    return createLocalDonor(donationNumber);
  }
}

function createLocalDonor(donationNumber) {
  const newDonor = {
    id: `local-${Date.now()}`,
    name: 'Anonymous',
    donation_number: donationNumber,
    type: 'Drop Off',
    status: 'Scheduled',
    items_count: 0,
    created_at: new Date().toISOString(),
    is_org: false,
  };
  saveLocalDonors([newDonor, ...loadLocalDonors()]);
  return { data: toDonorRow(newDonor), mocked: true };
}
