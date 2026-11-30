import { TEAM_DRIVE_AVATAR_SELECT, teamAvatarUrl } from "@/lib/teamAvatar";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { RKCButton } from "@/app/components/RKCButton";
import { RKCTag } from "@/app/components/RKCTag";
import { RKCCard, RKCCardImage, RKCCardContent } from "@/app/components/RKCCard";
import { ArrowLeft, Calendar, User, Share2, Facebook, Instagram, Mail, ChevronLeft, ChevronRight, X } from "lucide-react";
import { MateriaContentBlock } from "@/lib/cms";
import { supabase } from "@/lib/supabase";
import { trackPageView } from "@/lib/analytics";

type MateriaUI = {
  id: string;
  slug: string;
  titulo: string;
  resumo: string;
  seoTitle?: string;
  seoDescription?: string;
  imagem: string;
  autor: string;
  data: string;
  categoria: string;
  conteudo: string;
  contentBlocks: MateriaContentBlock[];
  interviews: Array<{
    id: string; title: string; format: "text" | "youtube" | "audio"; youtubeUrl: string;
    youtubeLinks?: string[]; audioUrl?: string; transcript?: string; thumbnailUrl?: string;
    questions: Array<{ question: string; answer: string }>;
    intervieweeName?: string; role?: string; theme?: string; community?: string; municipality?: string;
    interviewer?: string; authorship?: string; quotes?: Array<{ text: string; timecode?: string }>;
    chapters?: Array<{ title: string; timecode: string }>;
  }>;
  hashtags: string[];
  audioUrl: string;
  photoCredits: string;
  autorPerfil: {
    id: string;
    slug: string | null;
    nome: string;
    cargo: string | null;
    bio: string | null;
    foto: string | null;
  } | null;
};

type MateriaGaleriaItem = {
  id: string;
  materia_id: string;
  url: string;
  legenda: string | null;
  ordem: number | null;
  created_at: string | null;
};

function getYouTubeVideoId(input?: string | null) {
  if (!input) return null;
  try {
    const url = new URL(input.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let candidate = "";
    if (host === "youtu.be") candidate = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
      if (url.pathname === "/watch") candidate = url.searchParams.get("v") || "";
      else if (/^\/(embed|shorts|live|v)\//.test(url.pathname)) candidate = url.pathname.split("/").filter(Boolean)[1] || "";
    }
    return /^[\w-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function getEquipeHref(author: MateriaUI["autorPerfil"]) {
  if (!author) return "";
  return author.slug ? `/equipe/${author.slug}` : `/equipe/id/${author.id}`;
}

const PUBLIC_AUTHOR_FALLBACK_NAME = "Rede Kalunga Comunicações";
const PUBLIC_AUTHOR_FALLBACK_HREF = "/quem-somos";

function getTeamAvatarThumbUrl(path?: string | null) {
  if (!path) return null;
  return supabase.storage.from("team-avatars").getPublicUrl(path).data.publicUrl;
}

function formatDateBR(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
}

function sanitizeHtml(input: string) {
  if (!input) return "";
  return input
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/on\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/on\w+\s*=\s*'[^']*'/gi, "")
    .replace(/<img\b(?![^>]*\bloading=)/gi, '<img loading="lazy" decoding="async" fetchpriority="low"');
}

function hasHtmlContent(text?: string | null) {
  if (!text) return false;
  return /<\/?[a-z][\s\S]*>/i.test(text);
}

function renderLinkedText(text: string) {
  const parts: React.ReactNode[] = [];
  const pattern = /https?:\/\/[^\s<>"]+/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    parts.push(text.slice(cursor, index));
    const url = match[0].replace(/[.,;!?)]*$/, "");
    parts.push(<a key={index} href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all hover:text-[#0F7A3E]">{url}</a>);
    parts.push(match[0].slice(url.length));
    cursor = index + match[0].length;
  }
  parts.push(text.slice(cursor));
  return parts;
}

function renderTextWithParagraphs(text?: string | null) {
  if (!text) return null;
  const normalized = String(text).replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;

  const paragraphs = normalized.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  if (paragraphs.length === 0) return null;

  return paragraphs.map((paragraph, index) => (
    <p key={`p-${index}`} className="text-lg text-gray-700 leading-relaxed mb-6">
      {paragraph.split("\n").map((line, lineIndex, lines) => (
        <Fragment key={`l-${lineIndex}`}>
          {renderLinkedText(line)}
          {lineIndex < lines.length - 1 ? <br /> : null}
        </Fragment>
      ))}
    </p>
  ));
}

function renderLegacyContent(text?: string | null) {
  if (!text) return null;
  if (hasHtmlContent(text)) {
    return (
      <div
        className="article-content text-gray-700 leading-relaxed"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(text) }}
        style={{ fontSize: "1.125rem", lineHeight: "1.8" }}
      />
    );
  }

  return <div className="article-content">{renderTextWithParagraphs(text)}</div>;
}

function normalizeBlocks(raw: any): MateriaContentBlock[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((block: any, idx: number) => {
      if (!block || typeof block !== "object" || !block.type) return null;
      if (block.type === "image") {
        if (!block.url) return null;
        return {
          id: block.id || `image-${idx}`,
          type: "image" as const,
          url: String(block.url),
          caption: block.caption ? String(block.caption) : "",
          credit: block.credit ? String(block.credit) : "",
        };
      }

      if (block.type === "chart") {
        const data = Array.isArray(block.data) ? block.data.map((item: any) => ({ label: String(item?.label || ""), value: Number(item?.value) })).filter((item: any) => item.label && Number.isFinite(item.value)) : [];
        return { id: block.id || `chart-${idx}`, type: "chart" as const, title: String(block.title || ""), source: String(block.source || ""), note: String(block.note || ""), chartType: ["bar-vertical", "pie"].includes(block.chartType) ? block.chartType : "bar-horizontal", data };
      }
      if (block.type === "image-text") {
        return {
          id: block.id || `imgtxt-${idx}`,
          type: "image-text" as const,
          url: String(block.url || ""),
          text: String(block.text || ""),
          caption: block.caption ? String(block.caption) : "",
          credit: block.credit ? String(block.credit) : "",
          align: block.align === "right" ? "right" : "left",
          width: ["sm", "md", "lg"].includes(block.width) ? block.width : "md",
        };
      }

      if (["paragraph", "heading", "quote", "highlight"].includes(block.type)) {
        return {
          id: block.id || `text-${idx}`,
          type: block.type,
          text: block.text ? String(block.text) : "",
          size: block.size === "sm" || block.size === "lg" ? block.size : "md",
          author: block.author ? String(block.author) : "",
        } as MateriaContentBlock;
      }

      return null;
    })
    .filter(Boolean) as MateriaContentBlock[];
}

function textSizeClass(size?: string) {
  if (size === "sm") return "text-base";
  if (size === "lg") return "text-2xl";
  return "text-lg";
}

export function renderMateriaContentBlock(block: MateriaContentBlock) {
  if (block.type === "chart") {
    const max = Math.max(1, ...block.data.map((item) => item.value));
    const colors = ["#0f7a3e", "#d97706", "#2563eb", "#9333ea", "#0891b2", "#be123c", "#65a30d", "#c2410c"];
    const total = block.data.reduce((sum, item) => sum + Math.max(0, item.value), 0);
    let angle = 0;
    const pieGradient = block.data.map((item, index) => {
      const start = angle;
      angle += total > 0 ? Math.max(0, item.value) / total * 360 : 0;
      return `${colors[index % colors.length]} ${start}deg ${angle}deg`;
    }).join(", ");
    return <figure key={block.id} className="my-10 rounded-xl border border-[#0f3d2e]/15 bg-[#f8faf7] p-5 sm:p-7">
      <figcaption className="mb-5 text-xl font-bold text-[#0f3d2e]">{block.title || "Gráfico"}</figcaption>
      {block.chartType === "pie" ? <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-center">
        <div role="img" aria-label={`Gráfico de pizza: ${block.title}`} className="h-56 w-56 shrink-0 rounded-full shadow-inner" style={{ background: `conic-gradient(${pieGradient || "#d1d5db 0deg 360deg"})` }} />
        <ul className="w-full space-y-2">{block.data.map((item, index) => <li key={index} className="flex items-center justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2"><span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: colors[index % colors.length] }} /><span>{item.label}</span></span><strong className="shrink-0">{item.value.toLocaleString("pt-BR")}{total > 0 ? ` · ${(Math.max(0, item.value) / total * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : ""}</strong></li>)}</ul>
      </div> : block.chartType === "bar-vertical" ? <div role="img" aria-label={`Gráfico de barras verticais: ${block.title}`} className="flex h-64 items-end justify-around gap-3 border-b border-gray-300 px-1 pt-4">{block.data.map((item, index) => <div key={index} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2"><strong className="text-xs">{item.value.toLocaleString("pt-BR")}</strong><div className="flex w-full flex-1 items-end"><div className="mx-auto w-full max-w-16 rounded-t-md bg-[#0f7a3e] motion-safe:animate-[chart-grow_1s_ease-out_both]" style={{ height: `${Math.max(0, item.value) / max * 88}%` }} /></div><span className="w-full truncate text-center text-xs" title={item.label}>{item.label}</span></div>)}</div> : <div className="space-y-4" role="img" aria-label={`Gráfico de barras horizontais: ${block.title}`}>{block.data.map((item, index) => <div key={index}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{item.label}</span><strong>{item.value.toLocaleString("pt-BR")}</strong></div><div className="h-4 overflow-hidden rounded-full bg-gray-200"><div className="h-full rounded-full bg-[#0f7a3e] motion-safe:animate-[chart-grow_1s_ease-out_both]" style={{ width: `${Math.max(0, item.value) / max * 100}%` }} /></div></div>)}</div>}
      {block.note ? <p className="mt-4 text-sm text-gray-600">{block.note}</p> : null}
      {block.source ? <p className="mt-2 text-xs text-gray-500">Fonte: {block.source}</p> : null}
      <style>{`@keyframes chart-grow { from { width: 0; } }`}</style>
    </figure>;
  }


  if (block.type === "image") {
    return (
      <figure key={block.id} className="my-8">
        <img
          src={block.url}
          alt={block.caption || "Imagem da matéria"}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          sizes="(min-width: 1024px) 896px, 100vw"
          className="w-full rounded-xl border object-cover"
        />
        {(block.caption || block.credit) && (
          <figcaption className="text-sm text-gray-500 mt-2">
            {block.caption || ""}
            {block.caption && block.credit ? " • " : ""}
            {block.credit ? `Crédito: ${block.credit}` : ""}
          </figcaption>
        )}
      </figure>
    );
  }

  if (block.type === "image-text") {
    const widthClass = block.width === "sm" ? "md:w-[30%]" : block.width === "lg" ? "md:w-[50%]" : "md:w-[40%]";
    return (
      <div key={block.id} className={`my-8 flex gap-6 flex-col md:flex-row ${block.align === "right" ? "md:flex-row-reverse" : ""}`}>
        <figure className={`w-full ${widthClass}`}>
          <img
            src={block.url}
            alt={block.caption || "Imagem da matéria"}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            sizes="(min-width: 768px) 50vw, 100vw"
            className="w-full rounded-xl border object-cover"
          />
          {(block.caption || block.credit) && (
            <figcaption className="text-sm text-gray-500 mt-2">
              {block.caption || ""}
              {block.caption && block.credit ? " • " : ""}
              {block.credit ? `Crédito: ${block.credit}` : ""}
            </figcaption>
          )}
        </figure>
        <div className="flex-1 text-gray-700 leading-relaxed [&>h2]:font-bold [&>h2]:text-[#0F7A3E]">
          {(() => {
            const normalizedText = String(block.text || "").replace(/\r\n/g, "\n").trim();
            if (!normalizedText) return null;

            const paragraphs = normalizedText
              .split(/\n\s*\n/)
              .map((part) => part.trim())
              .filter(Boolean);

            return (
              <div className="space-y-4 leading-relaxed">
                {paragraphs.map((paragraph, paragraphIndex) => {
                  const htmlWithLineBreaks = sanitizeHtml(paragraph).replace(/\n/g, "<br />");
                  return <p key={`imgtxt-p-${paragraphIndex}`} dangerouslySetInnerHTML={{ __html: htmlWithLineBreaks }} />;
                })}
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  if (block.type === "heading") {
    if (!hasHtmlContent(block.text || "")) {
      return (
        <h2 key={block.id} className={`font-bold text-[#0F7A3E] mt-10 mb-4 ${textSizeClass(block.size)} whitespace-pre-line`}>
          {block.text || ""}
        </h2>
      );
    }

    return (
      <h2
        key={block.id}
        className={`font-bold text-[#0F7A3E] mt-10 mb-4 ${textSizeClass(block.size)}`}
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.text || "") }}
      />
    );
  }

  if (block.type === "quote") {
    if (!hasHtmlContent(block.text || "")) {
      return (
        <blockquote key={block.id} className="my-6 border-l-4 border-[#0F7A3E] pl-4 italic text-gray-700">
          <p className={`${textSizeClass(block.size)} whitespace-pre-line`}>{renderLinkedText(block.text || "")}</p>
          {block.author ? <cite className="block mt-2 text-sm not-italic text-gray-500">— {block.author}</cite> : null}
        </blockquote>
      );
    }

    return (
      <blockquote key={block.id} className="my-6 border-l-4 border-[#0F7A3E] pl-4 italic text-gray-700">
        <p className={textSizeClass(block.size)} dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.text || "") }} />
        {block.author ? <cite className="block mt-2 text-sm not-italic text-gray-500">— {block.author}</cite> : null}
      </blockquote>
    );
  }

  if (block.type === "highlight") {
    if (!hasHtmlContent(block.text || "")) {
      return (
        <aside key={block.id} className="my-6 border-l-4 border-[#F2B705] bg-[#FDF8E5] text-[#5f4b00] pl-4 py-3 pr-3 rounded-r-lg ml-2">
          <p className={`${textSizeClass(block.size)} mb-0 whitespace-pre-line`}>{block.text || ""}</p>
        </aside>
      );
    }

    return (
      <aside key={block.id} className="my-6 border-l-4 border-[#F2B705] bg-[#FDF8E5] text-[#5f4b00] pl-4 py-3 pr-3 rounded-r-lg ml-2">
        <p className={`${textSizeClass(block.size)} mb-0`} dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.text || "") }} />
      </aside>
    );
  }

  if (!hasHtmlContent(block.text || "")) {
    return (
      <div key={block.id}>
        {renderTextWithParagraphs(block.text || "")}
      </div>
    );
  }

  return <p key={block.id} className={`${textSizeClass(block.size)} text-gray-700 leading-relaxed mb-6`} dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.text || "") }} />;
}

export function MateriaDetalhes() {
  const params = useParams();
  const paramValue = (params as any).slug || (params as any).id;
  const interviewId = (params as any).interviewId as string | undefined;

  const [loading, setLoading] = useState(true);
  const [materia, setMateria] = useState<MateriaUI | null>(null);
  const [outrasMateria, setOutrasMateria] = useState<Array<{ id: string; slug: string; titulo: string; imagem: string; categoria: string }>>([]);
  const [galeria, setGaleria] = useState<MateriaGaleriaItem[]>([]);
  const [activeGalleryIndex, setActiveGalleryIndex] = useState<number | null>(null);

  const fallbackMateria = useMemo<MateriaUI>(() => ({
    id: "",
    slug: "",
    titulo: "",
    resumo: "",
    imagem: "",
    autor: "",
    data: "",
    categoria: "",
    conteudo: "",
    contentBlocks: [],
    interviews: [],
    hashtags: [],
    audioUrl: "",
    photoCredits: "",
    autorPerfil: null,
  }), []);

  useEffect(() => {
    if (!materia) return;
    const interview = interviewId ? materia.interviews.find((item) => item.id === interviewId) : null;
    const title = interview?.title || materia.seoTitle || materia.titulo;
    const description = interview?.transcript || materia.seoDescription || materia.resumo || "";
    const articlePath = `/materias/${encodeURIComponent(materia.slug)}`;
    const url = `https://kalungacomunicacoes.org${interview ? `${articlePath}/entrevistas/${encodeURIComponent(interview.id)}` : articlePath}`;
    const upsert = (attribute: "name" | "property", key: string, value: string) => {
      let tag = document.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!tag) {
        tag = document.createElement("meta");
        tag.setAttribute(attribute, key);
        document.head.appendChild(tag);
      }
      tag.content = value;
    };
    document.title = `${title} | Rede Kalunga Comunicações`;
    upsert("name", "description", description);
    upsert("property", "og:type", "article");
    upsert("property", "og:title", title);
    upsert("property", "og:description", description);
    upsert("property", "og:url", url);
    if (materia.imagem) upsert("property", "og:image", materia.imagem);
    upsert("name", "twitter:card", "summary_large_image");
    upsert("name", "twitter:title", title);
    upsert("name", "twitter:description", description);
    if (materia.imagem) upsert("name", "twitter:image", materia.imagem);
  }, [materia, interviewId]);

  useEffect(() => {
    if (!paramValue) return;

    (async () => {
      setLoading(true);
      let found: any = null;

      const bySlug = await supabase
        .from("materias")
        .select("id, slug, titulo, resumo, seo_title, seo_description, capa_url, banner_url, autor_nome, autor_id, autor_equipe_id, tags, conteudo, content_blocks, hashtags, audio_url, photo_credits, published_at, created_at, status")
        .eq("slug", paramValue)
        .eq("status", "published")
        .limit(1);

      if (!bySlug.error && bySlug.data && bySlug.data.length > 0) {
        found = bySlug.data[0];
      } else {
        const byId = await supabase
          .from("materias")
          .select("id, slug, titulo, resumo, seo_title, seo_description, capa_url, banner_url, autor_nome, autor_id, autor_equipe_id, tags, conteudo, content_blocks, hashtags, audio_url, photo_credits, published_at, created_at, status")
          .eq("id", paramValue)
          .eq("status", "published")
          .limit(1);

        if (!byId.error && byId.data && byId.data.length > 0) {
          found = byId.data[0];
        } else if (byId.error && /column .* does not exist/i.test(byId.error.message || "")) {
          const byIdFallback = await supabase
        .from("materias")
        .select("id, slug, titulo, resumo, capa_url, autor_nome, autor_id, autor_equipe_id, tags, conteudo, content_blocks, hashtags, audio_url, published_at, created_at, status")
            .eq("id", paramValue)
            .eq("status", "published")
            .limit(1);
          if (!byIdFallback.error && byIdFallback.data && byIdFallback.data.length > 0) {
            found = byIdFallback.data[0];
          }
        }
      }

      if (!found && bySlug.error && /column .* does not exist/i.test(bySlug.error.message || "")) {
        const bySlugFallback = await supabase
          .from("materias")
          .select("id, slug, titulo, resumo, capa_url, autor_nome, autor_id, autor_equipe_id, tags, conteudo, content_blocks, hashtags, audio_url, published_at, created_at, status")
          .eq("slug", paramValue)
          .eq("status", "published")
          .limit(1);
        if (!bySlugFallback.error && bySlugFallback.data && bySlugFallback.data.length > 0) {
          found = bySlugFallback.data[0];
        }
      }

      if (!found) {
        setLoading(false);
        setMateria(null);
        setOutrasMateria([]);
        setGaleria([]);
        return;
      }

      const resolvedAuthorId = found.autor_equipe_id || found.autor_id;
      let authorProfile: MateriaUI["autorPerfil"] = null;

      if (resolvedAuthorId) {
        const detailedAuthor = await supabase
          .from("equipe")
          .select(`id, nome, slug, cargo, bio, foto_url, avatar_url:foto_url, avatar_thumb_path,${TEAM_DRIVE_AVATAR_SELECT}`)
          .eq("id", resolvedAuthorId)
          .eq("is_public", true)
          .maybeSingle();

        const shouldFallbackAuthorLookup = !!detailedAuthor.error && /column .* does not exist/i.test(detailedAuthor.error.message || "");
        const fallbackAuthor = shouldFallbackAuthorLookup
          ? await supabase.from("equipe").select(`id, nome, slug, cargo, bio, foto_url,${TEAM_DRIVE_AVATAR_SELECT}`).eq("is_public",true).eq("id", resolvedAuthorId).maybeSingle()
          : null;

        const authorData = detailedAuthor.data || fallbackAuthor?.data;

        if (authorData) {
          authorProfile = {
            id: authorData.id,
            slug: authorData.slug || null,
            nome: authorData.nome || found.autor_nome || "",
            cargo: authorData.cargo || null,
            bio: authorData.bio || null,
            foto: teamAvatarUrl(authorData) || getTeamAvatarThumbUrl((authorData as any).avatar_thumb_path),
          };
        }
      }

      const heroImage = found.banner_url || found.capa_url || "";
      const mapped: MateriaUI = {
        id: found.id,
        slug: found.slug,
        titulo: found.titulo || "",
        resumo: found.resumo || "",
        seoTitle: found.seo_title || found.titulo || "",
        seoDescription: found.seo_description || found.resumo || "",
        imagem: heroImage,
        autor: authorProfile?.nome || found.autor_nome || "",
        data: formatDateBR(found.published_at || found.created_at),
        categoria: (found.tags && found.tags[0]) ? found.tags[0] : "Geral",
        conteudo: found.conteudo || "",
        contentBlocks: normalizeBlocks(found.content_blocks),
        interviews: (() => {
          // Supabase may return content_blocks as an array or as serialized JSON.
          // Read the interview collection independently of the visible article blocks.
          let storedBlocks = found.content_blocks;
          if (typeof storedBlocks === "string") {
            try { storedBlocks = JSON.parse(storedBlocks); } catch { storedBlocks = []; }
          }
          const rawBlocks = Array.isArray(storedBlocks) ? storedBlocks : [];
          const collection = rawBlocks.find((block: any) => block?.type === "interview_collection");
          let storedInterviews = collection?.interviews;
          if (typeof storedInterviews === "string") {
            try { storedInterviews = JSON.parse(storedInterviews); } catch { storedInterviews = []; }
          }
          const rawInterviews = Array.isArray(storedInterviews) ? storedInterviews : [];
          return rawInterviews.filter((interview: any) => interview && typeof interview === "object").map((interview: any, index: number) => ({
            ...interview,
            id: String(interview.id || `interview-${index + 1}`),
            title: String(interview.title || ""),
            format: interview.format === "youtube" || interview.format === "audio" ? interview.format : "text",
            youtubeUrl: String(interview.youtubeUrl || interview.youtube_url || ""),
            audioUrl: String(interview.audioUrl || interview.audio_url || ""),
            transcript: String(interview.transcript || ""),
            thumbnailUrl: String(interview.thumbnailUrl || interview.thumbnail_url || ""),
            questions: Array.isArray(interview.questions) ? interview.questions : [],
          }));
        })(),
        hashtags: Array.isArray(found.hashtags) ? found.hashtags.filter(Boolean) : [],
        audioUrl: found.audio_url || "",
        photoCredits: found.photo_credits || "",
        autorPerfil: authorProfile,
      };

      setMateria(mapped);

      const { data: galeriaData, error: galeriaError } = await supabase
        .from("materia_galeria")
        .select("id, materia_id, url, legenda, ordem, created_at")
        .eq("materia_id", found.id)
        .order("ordem", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: true });

      setGaleria(!galeriaError && Array.isArray(galeriaData) ? (galeriaData as MateriaGaleriaItem[]) : []);
      setActiveGalleryIndex(null);

      await trackPageView({
        pageType: "materia",
        path: interviewId ? `/materias/${mapped.slug || mapped.id}/entrevistas/${encodeURIComponent(interviewId)}` : `/materias/${mapped.slug || mapped.id}`,
        contentId: mapped.id,
        contentSlug: mapped.slug,
      });

      const { data: rel, error: relErr } = await supabase
        .from("materias")
        .select("id, slug, titulo, capa_url, capa_thumb_url, tags, published_at, created_at, status")
        .eq("status", "published")
        .neq("id", found.id)
        .order("published_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(3);

      setOutrasMateria(
        !relErr
          ? (rel || []).map((m: any) => ({
              id: m.id,
              slug: m.slug,
              titulo: m.titulo || "",
              imagem: m.capa_thumb_url || m.capa_url || "",
              categoria: (m.tags && m.tags[0]) ? m.tags[0] : "Geral",
            }))
          : []
      );

      setLoading(false);
    })();
  }, [paramValue]);

  const m = materia || fallbackMateria;
  const selectedInterview = interviewId ? m.interviews.find((interview) => interview.id === interviewId) : null;
  const hasBlocks = m.contentBlocks.length > 0;
  const hasGallery = galeria.length > 0;
  const normalizedAudioUrl = (m.audioUrl || "").trim();
  const hasValidAudioUrl = /^https?:\/\//i.test(normalizedAudioUrl);
  const normalizedPhotoCredits = (m.photoCredits || "").trim();
  const hasPhotoCredits = normalizedPhotoCredits.length > 0;
  const activeGalleryItem = activeGalleryIndex !== null ? galeria[activeGalleryIndex] : null;
  const publicAuthorName = (m.autorPerfil?.nome || m.autor || "").trim() || PUBLIC_AUTHOR_FALLBACK_NAME;
  const publicAuthorHref = m.autorPerfil ? getEquipeHref(m.autorPerfil) : PUBLIC_AUTHOR_FALLBACK_HREF;

  useEffect(() => {
    if (activeGalleryIndex === null) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveGalleryIndex(null);
        return;
      }

      if (event.key === "ArrowLeft") {
        setActiveGalleryIndex((current) => {
          if (current === null || galeria.length === 0) return null;
          return current === 0 ? galeria.length - 1 : current - 1;
        });
      }

      if (event.key === "ArrowRight") {
        setActiveGalleryIndex((current) => {
          if (current === null || galeria.length === 0) return null;
          return current === galeria.length - 1 ? 0 : current + 1;
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeGalleryIndex, galeria.length]);

  if (interviewId) {
    const interviewVideoUrls = selectedInterview?.format === "youtube"
      ? Array.from(new Set([selectedInterview.youtubeUrl, ...(selectedInterview.youtubeLinks || [])].filter(Boolean)))
      : [];
    const videoIds = interviewVideoUrls.map(getYouTubeVideoId).filter((value): value is string => Boolean(value));
    return <main className="min-h-screen bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <Link to={`/materias/${encodeURIComponent(m.slug || m.id)}`} className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-[#0F7A3E] hover:underline"><ArrowLeft className="h-4 w-4" />Voltar à matéria</Link>
        {loading ? <p className="text-gray-500">Carregando entrevista…</p> : !materia || !selectedInterview ? <p className="text-gray-500">Entrevista não encontrada.</p> : <article>
          <p className="mb-4 text-sm font-semibold text-[#0F7A3E]">Entrevista · {m.titulo}</p>
          <h1 className="mb-7 text-2xl font-bold leading-tight text-gray-950 sm:text-3xl">{/^entrevista\s+com\s+/i.test(selectedInterview.title || "") ? selectedInterview.title : `Entrevista com ${selectedInterview.title || "entrevistado(a)"}`}</h1>
          {(selectedInterview.intervieweeName || selectedInterview.role || selectedInterview.theme || selectedInterview.community || selectedInterview.municipality) ? <div className="mb-6 rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
            {selectedInterview.intervieweeName ? <p className="font-semibold text-gray-950">{selectedInterview.intervieweeName}</p> : null}
            {selectedInterview.role ? <p>{selectedInterview.role}</p> : null}
            {selectedInterview.theme ? <p className="mt-2"><strong>Tema:</strong> {selectedInterview.theme}</p> : null}
            {(selectedInterview.community || selectedInterview.municipality) ? <p><strong>Território:</strong> {[selectedInterview.community, selectedInterview.municipality].filter(Boolean).join(" · ")}</p> : null}
          </div> : null}
          {selectedInterview.format === "youtube" ? (videoIds.length
            ? <div className="space-y-5">{videoIds.map((videoId, index) => <div key={videoId} className="space-y-2"><h2 className="font-semibold text-gray-900">{videoIds.length > 1 ? `Vídeo ${index + 1}` : "Entrevista em vídeo"}</h2><div className="aspect-video overflow-hidden rounded-xl"><iframe className="h-full w-full" src={`https://www.youtube.com/embed/${videoId}?rel=0`} title={selectedInterview.title || "Entrevista no YouTube"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /></div></div>)}</div>
            : <p className="text-gray-600">Os vídeos desta entrevista serão adicionados em breve.</p>) : null}
          {selectedInterview.quotes?.length ? <section className="mt-6 space-y-3">{selectedInterview.quotes.map((quote, index) => <blockquote key={index} className="border-l-4 border-[#0F7A3E] bg-gray-50 px-4 py-3 text-gray-800"><p>“{quote.text}”</p>{quote.timecode ? <p className="mt-1 text-xs text-gray-500">Minutagem: {quote.timecode}</p> : null}</blockquote>)}</section> : null}
          {selectedInterview.chapters?.length ? <section className="mt-6 rounded-xl border p-4"><h2 className="font-semibold text-gray-950">Capítulos</h2><ul className="mt-2 space-y-1 text-sm text-gray-700">{selectedInterview.chapters.map((chapter, index) => <li key={index}><strong>{chapter.timecode}</strong> · {chapter.title}</li>)}</ul></section> : null}
          {selectedInterview.format === "audio" && selectedInterview.audioUrl ? <section className="rounded-xl border bg-gray-50 p-4"><h2 className="mb-3 font-semibold">Ouça a entrevista</h2><audio controls preload="none" className="w-full"><source src={selectedInterview.audioUrl} />Seu navegador não suporta áudio.</audio></section> : null}
          {selectedInterview.transcript ? <details className="mt-5 rounded-xl border p-4"><summary className="cursor-pointer font-semibold text-[#0F7A3E]">Ler transcrição</summary><div className="mt-3 whitespace-pre-wrap leading-relaxed text-gray-700">{selectedInterview.transcript}</div></details> : null}
          {selectedInterview.format === "text" ? <div className="mt-6 space-y-6">{selectedInterview.questions.map((pair, index) => <section key={index}><h2 className="font-semibold text-gray-950">{pair.question}</h2><p className="mt-2 whitespace-pre-wrap leading-relaxed text-gray-700">{pair.answer}</p></section>)}</div> : null}
        </article>}
      </div>
    </main>;
  }

  return (
    <div>
      <section className="relative min-h-[32rem] sm:min-h-[36rem] md:min-h-[40rem] flex items-stretch overflow-hidden">
        <div className="absolute inset-0">
          <img
            src={m.imagem}
            alt={m.titulo}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            sizes="100vw"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/70 to-black/35" />
        </div>

        <div className="relative z-10 w-full">
          <div className="mx-auto flex w-full max-w-5xl flex-col px-4 sm:px-6 lg:px-8 py-8 sm:py-10 md:py-12">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-3 sm:gap-4">
              <Link to="/materias" className="inline-flex items-center gap-2 text-white/90 hover:text-white transition-colors">
                <ArrowLeft className="w-4 h-4 flex-shrink-0" />
                <span className="leading-snug">Voltar para Matérias</span>
              </Link>
            </div>

            <h1
              className="article-hero-title font-bold text-white leading-[1.1] max-w-4xl break-words"
              style={{ fontSize: "clamp(1.95rem, 4.6vw, 4rem)" }}
            >
              {m.titulo}
            </h1>

            {!!m.resumo && (
              <p
                className="article-hero-subtitle mt-4 text-white/90 leading-relaxed max-w-4xl break-words"
                style={{ fontSize: "clamp(1rem, 2.2vw, 1.35rem)" }}
              >
                {m.resumo}
              </p>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-white/85">
              <div className="flex min-w-0 items-center gap-2">
                <User className="w-5 h-5" />
                <Link to={publicAuthorHref} className="hover:underline font-medium">{publicAuthorName}</Link>
              </div>
              <div className="flex items-center gap-2"><Calendar className="w-5 h-5" /><span>{m.data}</span></div>
              <RKCTag variant="yellow">{m.categoria}</RKCTag>
            </div>
          </div>
        </div>
      </section>

      {!!materia && m.interviews.length > 0 && (
        <nav aria-label="Navegação das entrevistas" className="sticky top-0 z-30 border-b border-gray-200 bg-white/95 shadow-sm backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-2 px-4 py-3 sm:px-6 lg:px-8">
            {m.interviews.slice(0, 3).map((interview, index) => (
              <Link
                key={interview.id}
                to={`/materias/${encodeURIComponent(m.slug || m.id)}/entrevistas/${encodeURIComponent(interview.id)}`}
                aria-label={/^entrevista\s+com\s+/i.test(interview.title || "") ? interview.title : `Entrevista com ${interview.title || `entrevistado(a) ${index + 1}`}`}
                className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border border-[#0F7A3E] px-3 py-2 text-xs font-semibold text-[#0F7A3E] transition hover:bg-[#0F7A3E]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A3E] focus-visible:ring-offset-2 sm:text-sm"
              >
                {interview.thumbnailUrl ? <img src={interview.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-8 w-8 shrink-0 rounded-full object-cover" /> : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F7A3E]/10 text-xs">{index + 1}</span>}
                <span className="min-w-0 break-words">{/^entrevista\s+com\s+/i.test(interview.title || "") ? interview.title : `Entrevista com ${interview.title || `entrevistado(a) ${index + 1}`}`}</span>
              </Link>
            ))}
            {m.interviews.length > 3 && (
              <a href="#entrevistas" aria-label={`Ver todas as ${m.interviews.length} entrevistas`} title="Ver todas as entrevistas" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#0F7A3E] text-xl font-medium text-[#0F7A3E] transition hover:bg-[#0F7A3E]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A3E] focus-visible:ring-offset-2">+</a>
            )}
          </div>
        </nav>
      )}

      <style>{`
        .article-content p,
        .article-hero-subtitle { text-align: justify; text-indent: 0; }
        .article-hero-title { text-align: justify; text-indent: 0; }
        .article-content blockquote p,
        .article-content aside p { text-align: left; text-indent: 0; }
      `}</style>
      <article id="materia-conteudo" className="scroll-mt-20 py-16 md:py-24 bg-white">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          {loading && <div className="text-sm text-gray-500 mb-8">Carregando matéria...</div>}
          {!loading && !materia && <div className="text-sm text-gray-500 mb-8">Matéria não encontrada ou não publicada.</div>}

          {!!materia && (
            <>
              <div className="prose prose-lg max-w-none">
                {hasBlocks ? (
                  <div className="article-content">{m.contentBlocks.map((block) => renderMateriaContentBlock(block))}</div>
                ) : (
                  renderLegacyContent(m.conteudo)
                )}
              </div>

              {m.interviews.length > 0 && (
                <section id="entrevistas" className="mt-10 scroll-mt-24 border-t border-gray-200 pt-6" aria-labelledby="article-interviews-title">
                  <h2 id="article-interviews-title" className="mb-4 text-xl font-bold text-[#0F7A3E]">Entrevistas</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {m.interviews.map((interview, index) => <Link
                      key={interview.id}
                      to={`/materias/${encodeURIComponent(m.slug || m.id)}/entrevistas/${encodeURIComponent(interview.id)}`}
                      className="group flex min-w-0 items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 transition hover:border-[#0F7A3E] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A3E]"
                    >
                      {interview.thumbnailUrl ? <img src={interview.thumbnailUrl} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-full object-cover" /> : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-xs font-semibold text-[#0F7A3E]">{index + 1}</div>}
                      <span className="min-w-0 text-sm font-semibold leading-tight text-gray-900 group-hover:text-[#0F7A3E]">{/^entrevista\s+com\s+/i.test(interview.title || "") ? interview.title : `Entrevista com ${interview.title || `entrevistado(a) ${index + 1}`}`}</span>
                    </Link>)}
                  </div>
                </section>
              )}

              {m.hashtags.length > 0 && (
                <div className="mt-10 pt-6 border-t border-gray-200">
                  <h3 className="font-semibold text-base text-[#2E2E2E] mb-3">Hashtags</h3>
                  <div className="flex flex-wrap gap-2">
                    {m.hashtags.map((tag) => (
                      <span key={tag} className="px-3 py-1 rounded-full text-sm bg-gray-100 text-gray-700">{tag}</span>
                    ))}
                  </div>
                </div>
              )}

              {hasGallery && (
                <section className="mt-10 pt-6 border-t border-gray-200">
                  <h3 className="font-semibold text-base text-[#2E2E2E] mb-4">Galeria de fotos</h3>
                  <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                    {galeria.map((item, index) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveGalleryIndex(index)}
                        className="group relative overflow-hidden rounded-xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F7A3E] focus-visible:ring-offset-2"
                        aria-label={`Abrir imagem ${index + 1} da galeria`}
                      >
                        <img
                          src={item.url}
                          alt={item.legenda || `Imagem ${index + 1} da galeria da matéria`}
                          loading="lazy"
                          decoding="async"
                          fetchPriority="low"
                          sizes="(min-width: 1024px) 220px, (min-width: 640px) 33vw, 50vw"
                          className="w-full h-40 sm:h-44 md:h-40 lg:h-36 object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {hasGallery && hasPhotoCredits && (
                <div className="mt-4 text-sm text-gray-500">
                  <strong>Fotos:</strong> {normalizedPhotoCredits}
                </div>
              )}

              {hasValidAudioUrl && (
                <div className="mt-8 p-4 rounded-xl border bg-gray-50">
                  <h3 className="font-semibold text-base text-[#2E2E2E] mb-2">Ouça esta matéria</h3>
                  <audio controls preload="none" className="w-full">
                    <source src={normalizedAudioUrl} />
                    Seu navegador não suporta áudio.
                  </audio>
                </div>
              )}

              <div className="mt-12 pt-8 border-t border-gray-200">
                <div className="flex items-center justify-between flex-wrap gap-4">
                  <h3 className="font-bold text-lg text-[#2E2E2E]">Compartilhe esta matéria</h3>
                  <div className="flex gap-3">
                    <button className="w-10 h-10 rounded-full bg-[#0F7A3E] hover:bg-[#0d6633] transition-colors flex items-center justify-center"><Facebook className="w-5 h-5 text-white" /></button>
                    <button className="w-10 h-10 rounded-full bg-[#0F7A3E] hover:bg-[#0d6633] transition-colors flex items-center justify-center"><Instagram className="w-5 h-5 text-white" /></button>
                    <button className="w-10 h-10 rounded-full bg-[#0F7A3E] hover:bg-[#0d6633] transition-colors flex items-center justify-center"><Mail className="w-5 h-5 text-white" /></button>
                    <button className="w-10 h-10 rounded-full bg-[#0F7A3E] hover:bg-[#0d6633] transition-colors flex items-center justify-center"><Share2 className="w-5 h-5 text-white" /></button>
                  </div>
                </div>
              </div>

              <div className="mt-12">
                <RKCCard className="bg-gradient-to-br from-[#0F7A3E]/5 to-[#2FA866]/5">
                  <RKCCardContent className="p-8">
                    {m.autorPerfil ? (
                      <Link to={getEquipeHref(m.autorPerfil)} className="flex items-start gap-4 group">
                        <div className="w-16 h-16 rounded-full overflow-hidden bg-gradient-to-br from-[#0F7A3E] to-[#2FA866] flex items-center justify-center flex-shrink-0">
                          {m.autorPerfil.foto ? (
                            <img
                              src={m.autorPerfil.foto}
                              alt={m.autorPerfil.nome}
                              loading="lazy"
                              decoding="async"
                              fetchPriority="low"
                              sizes="64px"
                              className="w-full h-full object-cover"
                            />
                          ) : <User className="w-8 h-8 text-white" />}
                        </div>
                        <div>
                          <h4 className="font-bold text-lg text-[#2E2E2E] mb-1 group-hover:underline">{m.autorPerfil.nome}</h4>
                          {m.autorPerfil.cargo && <p className="text-sm text-gray-500 mb-1">{m.autorPerfil.cargo}</p>}
                          <p className="text-gray-600 leading-relaxed">{m.autorPerfil.bio || "Conheça mais sobre este integrante da Rede Kalunga Comunicações."}</p>
                        </div>
                      </Link>
                    ) : (
                      <Link to={PUBLIC_AUTHOR_FALLBACK_HREF} className="flex items-start gap-4 group">
                        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#0F7A3E] to-[#2FA866] flex items-center justify-center flex-shrink-0"><User className="w-8 h-8 text-white" /></div>
                        <div><h4 className="font-bold text-lg text-[#2E2E2E] mb-2 group-hover:underline">{publicAuthorName}</h4></div>
                      </Link>
                    )}
                  </RKCCardContent>
                </RKCCard>
              </div>
            </>
          )}
        </div>
      </article>

      {activeGalleryItem && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 p-4 sm:p-8 flex items-center justify-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveGalleryIndex(null)}
        >
          <div className="relative w-full max-w-5xl" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              onClick={() => setActiveGalleryIndex(null)}
              className="absolute -top-12 right-0 text-white/90 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 rounded"
              aria-label="Fechar galeria"
            >
              <X className="w-7 h-7" />
            </button>

            {galeria.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveGalleryIndex((current) => (current === null || current === 0 ? galeria.length - 1 : current - 1))}
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/50 hover:bg-black/70 text-white p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  aria-label="Imagem anterior"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveGalleryIndex((current) => (current === null || current === galeria.length - 1 ? 0 : current + 1))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/50 hover:bg-black/70 text-white p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  aria-label="Próxima imagem"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <img
              src={activeGalleryItem.url}
              alt={activeGalleryItem.legenda || "Imagem ampliada da galeria"}
              loading="eager"
              decoding="async"
              fetchPriority="high"
              sizes="100vw"
              className="w-full max-h-[80vh] object-contain rounded-xl"
            />
            {activeGalleryItem.legenda && (
              <p className="text-center text-white/90 text-sm mt-3">{activeGalleryItem.legenda}</p>
            )}
          </div>
        </div>
      )}

      <section className="py-16 bg-gradient-to-br from-[#0F7A3E] to-[#2FA866]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl font-bold text-white mb-4">Gostou desta matéria?</h2>
          <p className="text-lg text-white/90 mb-8">Assine nossa newsletter e receba mais histórias do Território Kalunga</p>
          <Link to="/newsletter"><RKCButton variant="accent" size="lg">Assinar Newsletter</RKCButton></Link>
        </div>
      </section>

      <section className="py-16 md:py-24 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl font-bold text-[#2E2E2E] mb-8">Leia também</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {outrasMateria.map((outra) => (
              <Link key={outra.id} to={`/materias/${outra.slug}`}>
                <RKCCard className="h-full hover:scale-[1.02] transition-transform">
                  <RKCCardImage src={outra.imagem} alt={outra.titulo} />
                  <RKCCardContent>
                    <RKCTag variant="green" className="mb-3">{outra.categoria}</RKCTag>
                    <h3 className="font-bold text-lg text-[#2E2E2E]">{outra.titulo}</h3>
                  </RKCCardContent>
                </RKCCard>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
