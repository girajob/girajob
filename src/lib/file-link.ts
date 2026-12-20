/** Private files open under girajob.com.br (/api/public/arquivo) instead of the storage host's address. */
const SIGNED_PREFIX = "/storage/v1/object/sign/";

/** Only a signed object path of our own storage, never another host or path. */
export function isStorageSignedPath(u: string): boolean {
  return u.startsWith(SIGNED_PREFIX) && !u.includes("://") && !u.includes("..") && !u.includes("\\") && /[?&]token=/.test(u);
}

/** Turns a storage signed URL into a link on our domain; anything else is returned as is. */
export function ownDomainFileUrl(signedUrl: string): string {
  try {
    const url = new URL(signedUrl);
    const path = url.pathname + url.search;
    return isStorageSignedPath(path) ? `/api/public/arquivo?u=${encodeURIComponent(path)}` : signedUrl;
  } catch {
    return signedUrl;
  }
}
