import { useEffect, useState } from "react";
import {
  Apps20Regular, ArrowDownload20Regular, Code20Regular, Document20Regular,
  Folder20Regular, FolderMultiple20Regular, Games20Regular, Image20Regular,
  MoviesAndTv20Regular, MusicNote220Regular, Settings20Regular,
} from "@fluentui/react-icons";
import { knownTooltip, useKnownCatalog } from "../../components/known";
import { Button, Spinner, cx } from "../../components/ui";
import { api, errorText } from "../../lib/api";
import { formatBytes, formatPercent } from "../../lib/format";
import { NodeFlags, type VizNode } from "../../lib/types";
import { flowBands, flowItems } from "./flow";
import "./flow.css";

function folderIcon(n: VizNode) {
  if (n.kind === "files") return <Document20Regular />;
  if (n.kind === "other") return <FolderMultiple20Regular />;
  const name = n.name.replace(/İ/g, "i").toLowerCase();
  if (/^(appdata|program files( \(x86\))?|programdata|applications)$/.test(name)) return <Apps20Regular />;
  if (/^(windows|system32)$/.test(name)) return <Settings20Regular />;
  if (/^(games|oyunlar|steam|epic games)$/.test(name)) return <Games20Regular />;
  if (/^(video(s|lar)?|movies)$/.test(name)) return <MoviesAndTv20Regular />;
  if (/^(projects|projeler|src|\.gradle|\.android)$/.test(name)) return <Code20Regular />;
  if (/^(downloads|indirilenler)$/.test(name)) return <ArrowDownload20Regular />;
  if (/^(pictures|resimler|fotoğraflar)$/.test(name)) return <Image20Regular />;
  if (/^(music|müzik)$/.test(name)) return <MusicNote220Regular />;
  if (/^(documents|belgeler)$/.test(name)) return <Document20Regular />;
  return <Folder20Regular />;
}

interface Props {
  focus: number;
  live: boolean;
  revision: number;
  onOpen: (id: number) => void;
  onDetails: (files: boolean) => void;
  onMenu: (n: VizNode, x: number, y: number) => void;
}

export function FlowView({ focus, live, revision, onOpen, onDetails, onMenu }: Props) {
  const [root, setRoot] = useState<VizNode | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState<number | null>(null);
  const catalog = useKnownCatalog();

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    async function refresh() {
      try {
        const data = await api.getViz(focus, 1);
        if (!cancelled) {
          setError("");
          setRoot(data);
        }
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
      if (live && !cancelled) timer = window.setTimeout(refresh, 1500);
    }
    refresh();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [focus, revision, live]);

  const bands = root ? flowBands(flowItems(root)) : [];
  if (!error && (!root || !bands.length) && live) return <div className="flow-notice"><Spinner /> Klasörler okunuyor…</div>;
  if (error || !bands.length) {
    return (
      <div className="flow-notice">
        {error || (root ? "Bu konumda boyutu ölçülebilen öğe yok." : <Spinner />)}
        {(error || root) && <Button onClick={() => onDetails(true)}>Ayrıntıları aç</Button>}
      </div>
    );
  }
  if (!root) return null;

  function open(n: VizNode) {
    if (n.kind === "dir" && !(n.flags & NodeFlags.LINK)) onOpen(n.id);
    else onDetails(n.kind === "files");
  }

  return (
    <section className="flow-view" aria-label="Alan dağılımı">
      <div className="flow-source">
        <img src="/drive.svg" alt="" draggable={false} />
        <strong className="num">{formatBytes(root.size)}</strong>
        <span className="text-sm text-ink-2">{focus === 0 ? "Taranan alan" : "Klasör boyutu"}</span>
      </div>
      <div className="flow-chart" style={{ height: `min(100%, ${Math.max(4, bands.length) * 7.2}vh)` }}>
        <svg viewBox={`0 0 500 ${bands.length * 100}`} preserveAspectRatio="none" aria-hidden="true">
          {bands.map(({ node, color, path }, i) => (
            <g key={i}>
              <linearGradient id={`band-${i}`}>
                <stop stopColor="#9983ed" stopOpacity=".32" />
                <stop offset="1" stopColor={color} stopOpacity=".88" />
              </linearGradient>
              <path
                d={path}
                fill={`url(#band-${i})`}
                stroke={color}
                strokeWidth=".85"
                strokeOpacity=".48"
                vectorEffect="non-scaling-stroke"
                opacity={active == null || active === i ? 1 : 0.28}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onClick={() => open(node)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (node.kind === "dir") onMenu(node, e.clientX, e.clientY);
                }}
              >
                <title>{node.name} · {formatBytes(node.size)}</title>
              </path>
            </g>
          ))}
        </svg>
        <div className="flow-targets">
          {bands.map(({ node, color }, i) => {
            const entry = node.known && catalog.get(node.known.id);
            const hint = entry && node.known ? knownTooltip(entry, node.known.inherited) : "";
            const aggregate = node.kind !== "dir";
            return (
              <button
                key={node.kind + node.id}
                className={cx("flow-row", active === i && "is-active")}
                title={[aggregate ? node.name + " · Ayrıntıları aç" : node.path, hint].filter(Boolean).join("\n")}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => open(node)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!aggregate) onMenu(node, e.clientX, e.clientY);
                }}
              >
                <span className="flow-icon" style={{ background: color + "30", color: `color-mix(in srgb, ${color}, var(--ink) 34%)` }}>
                  {folderIcon(node)}
                </span>
                <span className="min-w-0 flex-1 truncate text-left font-semibold">{node.name}</span>
                {node.flags & NodeFlags.PARTIAL_BELOW ? <span className="text-xs text-warn">eksik</span> : null}
                <span className="num font-semibold">{formatBytes(node.size)}</span>
                <span className="num w-13 text-right text-[13px] text-ink-2">{formatPercent(node.size * 100 / root.size)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
