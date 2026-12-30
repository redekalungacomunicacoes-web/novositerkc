import { normalizeRkcMediaUrl, supabase } from "@/lib/supabase";
import { uploadSiteImage } from "@/lib/siteDrive";

export const FOOTER_DESCRIPTION_MAX_CHARS = 160;
export const FOOTER_STORAGE_BUCKET = "site-assets";

export type FooterSettings = {
  id?: string | number;
  footer_logo_path: string | null;
  favicon_path: string | null;
  footer_description: string | null;
  footer_email: string | null;
  footer_instagram_url: string | null;
  footer_whatsapp: string | null;
  footer_facebook_url: string | null;
  footer_linkedin_url: string | null;
  footer_youtube_url: string | null;
  footer_location: string | null;
  footer_address_short: string | null;
  footer_maps_url: string | null;
};

const FOOTER_COLUMNS = `
  id,
  footer_logo_path,
  favicon_path,
  footer_description,
  footer_email,
  footer_instagram_url,
  footer_whatsapp,
  footer_facebook_url,
  footer_linkedin_url,
  footer_youtube_url,
  footer_location,
  footer_address_short,
  footer_maps_url
`;

function normalize(data?: Partial<FooterSettings> | null): FooterSettings {
  return {
    id: data?.id,
    footer_logo_path: data?.footer_logo_path ?? null,
    favicon_path: data?.favicon_path ?? null,
    footer_description: data?.footer_description ?? null,
    footer_email: data?.footer_email ?? null,
    footer_instagram_url: data?.footer_instagram_url ?? null,
    footer_whatsapp: data?.footer_whatsapp ?? null,
    footer_facebook_url: data?.footer_facebook_url ?? null,
    footer_linkedin_url: data?.footer_linkedin_url ?? null,
    footer_youtube_url: data?.footer_youtube_url ?? null,
    footer_location: data?.footer_location ?? null,
    footer_address_short: data?.footer_address_short ?? null,
    footer_maps_url: data?.footer_maps_url ?? null,
  };
}

const FOOTER_SETTINGS_CACHE_TTL_MS = 30_000;
let footerSettingsCache: { value: FooterSettings; expiresAt: number } | null = null;
let footerSettingsRequest: Promise<FooterSettings> | null = null;

export async function getFooterSettings(): Promise<FooterSettings> {
  const now = Date.now();
  if (footerSettingsCache && footerSettingsCache.expiresAt > now) return footerSettingsCache.value;
  if (footerSettingsRequest) return footerSettingsRequest;

  footerSettingsRequest = (async () => {
  const { data, error } = await supabase
    .from("configuracoes_site")
    .select(FOOTER_COLUMNS)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  const value = normalize(data);
  footerSettingsCache = { value, expiresAt: Date.now() + FOOTER_SETTINGS_CACHE_TTL_MS };
  return value;
  })();

  try {
    return await footerSettingsRequest;
  } finally {
    footerSettingsRequest = null;
  }
}

export async function upsertFooterSettings(patch: Partial<FooterSettings>) {
  const current = await getFooterSettings();
  const normalizedPatch = { ...patch };
  for (const key of ["footer_logo_path", "favicon_path"] as const) {
    const value = normalizedPatch[key];
    if (typeof value === "string") normalizedPatch[key] = normalizeRkcMediaUrl(value);
  }
  const payload = {
    ...normalizedPatch,
    updated_at: new Date().toISOString(),
  };

  if (current.id) {
    const { data, error } = await supabase
      .from("configuracoes_site")
      .update(payload)
      .eq("id", current.id)
      .select(FOOTER_COLUMNS)
      .maybeSingle();

    if (error) throw error;
    footerSettingsCache = null;
    return normalize(data);
  }

  const { data, error } = await supabase
    .from("configuracoes_site")
    .insert(payload)
    .select(FOOTER_COLUMNS)
    .maybeSingle();

  if (error) throw error;
  footerSettingsCache = null;
  return normalize(data);
}

export function buildPublicStorageUrl(path: string | null | undefined, bucket = FOOTER_STORAGE_BUCKET) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path)) return normalizeRkcMediaUrl(path);
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

export function normalizeWhatsappLink(value: string | null | undefined) {
  if (!value) return "";
  const trimmed = value.trim();
  if (!trimmed) return "";

  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  return `https://wa.me/${digits}`;
}

export function isValidEmail(value: string) {
  if (!value.trim()) return true;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isLikelyUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;

  try {
    new URL(trimmed);
    return true;
  } catch {
    return false;
  }
}

export async function uploadFooterLogo(file: File) {
  return uploadSiteImage(file, "logo");
}

export async function uploadFavicon(file: File) {
  return uploadSiteImage(file, "favicon");
}

export function getFaviconMimeType(pathOrUrl: string | null | undefined) {
  if (!pathOrUrl) return undefined;

  const cleanPath = pathOrUrl.split("?")[0]?.toLowerCase() ?? "";
  if (cleanPath.endsWith(".png")) return "image/png";
  if (cleanPath.endsWith(".ico")) return "image/x-icon";
  if (cleanPath.endsWith(".svg")) return "image/svg+xml";

  return undefined;
}
