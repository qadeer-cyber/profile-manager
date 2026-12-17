import React, { useState } from 'react';
import { copyText } from '../lib/clipboard.js';
import '../get-started.css';

// Which device this profile stands for: the owner's name for it, what it reports as, its MAC label and a short code.
export function DeviceCard({ device }) {
  const [copied, setCopied] = useState('');
  if (!device) return null;
  const copy = async (what, text) => { setCopied((await copyText(text)) ? what : 'failed'); setTimeout(() => setCopied(''), 1800); };
  return <section className="device-card" aria-label="Device">
    <h4>Device</h4>
    <div className="device-rows">
      <div><span>Device name</span><strong>{device.name || <span className="muted">Not named</span>}</strong></div>
      <div><span>Reports as</span><strong>{device.reportsAs}</strong></div>
      <div><span>MAC address</span><strong className="mono-sm">{device.mac || '—'}</strong>
        {device.mac && <button type="button" className="ghost" onClick={() => copy('mac', device.mac)} aria-label="Copy MAC address">{copied === 'mac' ? 'Copied' : copied === 'failed' ? 'Could not copy' : 'Copy'}</button>}</div>
      <div><span>Device code</span><strong className="mono-sm">{device.code}</strong></div>
    </div>
</section>;
}
