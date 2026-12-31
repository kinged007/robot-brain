export function isHttpUrl(url: string): boolean {
  return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(url);
}

function isHomeHost(host: string): boolean {
  if (host.includes(':')) return host === '::1' || /^(f[cd]|fe80)/.test(host);
  const ipv4 = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      // Carrier-grade NAT range, which Tailscale uses.
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  if (!host.includes('.')) return /[a-z]/.test(host) && !host.startsWith('0x');
  return /\.(local|lan|home|home\.arpa|internal|localhost|ts\.net)$/.test(host);
}

/** Plain http to an address outside the home network sends the key unencrypted. */
export function isInsecureUrl(url: string): boolean {
  const authority = /^\s*http:\/\/([^/?#\\]*)/i.exec(url)?.[1];
  if (!authority) return false;
  const hostAndPort = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
  const host = hostAndPort.startsWith('[')
    ? hostAndPort.slice(1, hostAndPort.indexOf(']'))
    : hostAndPort.split(':')[0].replace(/\.$/, '');
  return host !== '' && !isHomeHost(host);
}
