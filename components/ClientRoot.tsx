'use client';
import { asset } from '@/lib/core/env';
import dynamic from 'next/dynamic';

// The studio is fully client-side (IndexedDB, iframes, editors), so it skips server rendering.
const Studio = dynamic(() => import('./Studio'), {
  ssr: false,
  loading: () => <div className="splash"><img src={asset('icons/icon.svg')} alt="" width={84} height={84} /><span>Opening your workshop…</span></div>
});

export default function ClientRoot() { return <Studio />; }
