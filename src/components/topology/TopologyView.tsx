'use client';
import Link from 'next/link';
import { memo, startTransition, useMemo, useState, type CSSProperties } from 'react';
import { childrenOf, layoutTopology, linkText, nodeLines, NODE_H, NODE_W, type NodeKind, type Topology, type TopoNode } from '@/lib/topology';
import { useIsPhone, usePoll } from '../client';
import { Notice, StatusLabel, type StatusKind } from '../ui';

type Data = Topology & { now: number; docker: boolean };

const KIND: Record<NodeKind, string> = { internet: 'Internet', gateway: 'Gateway', switch: 'Switch', host: 'Device', bridge: 'Docker network', service: 'Service', external: 'External endpoint' };

const statusKind = (s: TopoNode['status']): StatusKind => s;

const hrefOf = (n: TopoNode) => (n.ref?.host ? `/?device=${encodeURIComponent(n.ref.host)}` : n.ref?.monitor !== undefined ? `/monitors/${n.ref.monitor}` : null);

/** One node on the map: a hairline box, name, then status and latency as text. */
const MapNode = memo(function MapNode({ n }: { n: ReturnType<typeof layoutTopology>['nodes'][number] }) {
  const href = hrefOf(n);
  const lines = nodeLines(n);
  const body = (
    <g transform={`translate(${n.x}, ${n.y})`} className="topo-node" data-kind={n.kind} data-s={n.status}>
      <title>{`${KIND[n.kind]}: ${n.label}${n.detail ? ` (${n.detail})` : ''}. ${linkText(n)}`}</title>
      <rect width={NODE_W} height={NODE_H} rx={3} />
      <rect className="topo-mark" x={0} y={0} width={3} height={NODE_H} />
      <text x={12} y={16} className="topo-label">
        {lines.label}
      </text>
      <text x={12} y={31} className="topo-sub">
        {lines.sub}
      </text>
    </g>
  );
  return href ? (
    // Named by its title: kind, name, detail, then status and latency in words.
    <a href={href}>
      {body}
    </a>
  ) : (
    body
  );
});

const TopologyMap = memo(function TopologyMap({ topo }: { topo: Topology }) {
  const layout = useMemo(() => layoutTopology(topo), [topo]);
  const pad = 12;
  return (
    <div className="topo-scroll" tabIndex={0} role="region" aria-label="Network map, scrollable">
      <svg className="topo-map" style={{ '--topo-w': `${layout.width + pad * 2}px` } as CSSProperties} width={layout.width + pad * 2} height={layout.height + pad * 2} viewBox={`${-pad} ${-pad} ${layout.width + pad * 2} ${layout.height + pad * 2}`} aria-label={`Network map: ${topo.nodes.length} nodes. The list view has the same information.`}>
        <g aria-hidden="true">
          {layout.links.map(({ from, to }) => {
            const x1 = from.x + NODE_W;
            const y1 = from.y + NODE_H / 2;
            const x2 = to.x;
            const y2 = to.y + NODE_H / 2;
            const mx = (x1 + x2) / 2;
            return <path key={to.id} className="topo-link" data-s={to.status} d={`M${x1},${y1} H${mx} V${y2} H${x2}`} />;
          })}
        </g>
        {layout.nodes.map((n) => (
          <MapNode key={n.id} n={n} />
        ))}
      </svg>
    </div>
  );
});

function TreeList({ topo, parent }: { topo: Topology; parent: string | null }) {
  const kids = childrenOf(topo, parent);
  if (!kids.length) return null;
  return (
    <ul className={parent === null ? 'topo-tree' : 'topo-sub-list'}>
      {kids.map((n) => {
        const href = hrefOf(n);
        return (
          <li key={n.id}>
            <div className="topo-row">
              <span className="stack-sm gap-0 min-0 grow">
                <span className="xsmall muted">{KIND[n.kind]}</span>
                {href ? (
                  <Link href={href} className="w-medium truncate">
                    {n.label}
                  </Link>
                ) : (
                  <span className="w-medium truncate">{n.label}</span>
                )}
                {n.detail ? <span className="xsmall muted mono truncate">{n.detail}</span> : null}
              </span>
              {n.kind === 'bridge' ? null : <StatusLabel s={statusKind(n.status)} label={linkText(n)} className="num" />}
            </div>
            <TreeList topo={topo} parent={n.id} />
          </li>
        );
      })}
    </ul>
  );
}

export function TopologyView({ initial }: { initial: Data }) {
  const { data, error } = usePoll<Data>('/api/topology', 5000, initial);
  const topo = data ?? initial;
  // null: the viewport decides (map on wide screens, list on phones) without a flash.
  const [view, setView] = useState<'map' | 'list' | null>(null);
  const phone = useIsPhone();
  const shown = view ?? (phone ? 'list' : 'map');
  const { devices, endpoints, bridges } = useMemo(() => {
    const count = (k: NodeKind[]) => topo.nodes.filter((n) => k.includes(n.kind)).length;
    return {
      devices: count(['host', 'switch', 'gateway']) - (topo.nodes.some((n) => n.id === 'lan') ? 1 : 0),
      endpoints: count(['service', 'external']),
      bridges: count(['bridge']),
    };
  }, [topo.nodes]);
  return (
    <div className="page">
      <div className="page-head">
        <div className="stack-sm gap-1">
          <h1>Network</h1>
          <p className="sub">
            {devices} {devices === 1 ? 'device' : 'devices'} · {endpoints} monitored {endpoints === 1 ? 'endpoint' : 'endpoints'}
            {bridges ? ` · ${bridges} Docker ${bridges === 1 ? 'network' : 'networks'}` : ''}
          </p>
        </div>
        <span className="spacer" />
        <div className="seg" role="group" aria-label="Network view">
          <button type="button" aria-pressed={shown === 'map'} onClick={() => startTransition(() => setView('map'))}>
            Map
          </button>
          <button type="button" aria-pressed={shown === 'list'} onClick={() => startTransition(() => setView('list'))}>
            List
          </button>
        </div>
      </div>
      {error ? <Notice tone="error">Live updates paused: {error}</Notice> : null}
      <p className="small muted">Logical layout: devices under the core switch, services under the device they run on, outside endpoints under the internet. Latency is the last check.</p>
      <div className="topo" data-view={view ?? 'auto'}>
        <section className="panel topo-map-panel" aria-label="Network map">
          <TopologyMap topo={topo} />
        </section>
        <section className="panel topo-list-panel" aria-labelledby="topo-list-h">
          <div className="panel-head">
            <h2 id="topo-list-h">Network list</h2>
          </div>
          <TreeList topo={topo} parent={null} />
        </section>
      </div>
      {!topo.docker ? <p className="xsmall muted">Docker networks appear here when the Docker socket is reachable.</p> : null}
    </div>
  );
}
