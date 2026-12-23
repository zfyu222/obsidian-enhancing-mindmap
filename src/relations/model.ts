export interface RelationOffset {
    dx: number;
    dy: number;
}

export interface RelationData {
    id: string;
    from: string;
    to: string;
    label?: string;
    cp1?: RelationOffset;
    cp2?: RelationOffset;
    lineStyle?: 'dashed' | 'solid';
    arrow?: 'end' | 'both' | 'none';
    color?: string;
}

function validOffset(value: unknown): RelationOffset | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const { dx, dy } = value as any;
    if (typeof dx !== 'number' || typeof dy !== 'number' || !Number.isFinite(dx) || !Number.isFinite(dy)) return undefined;
    return { dx: Math.round(dx), dy: Math.round(dy) };
}

export function validateRelations(value: any): RelationData[] {
    if (!Array.isArray(value) || value.length > 10000) throw Error('Invalid relations');
    const ids = new Set<string>(), pairs = new Set<string>();
    const allowed = new Set(['id', 'from', 'to', 'label', 'cp1', 'cp2', 'lineStyle', 'arrow', 'color']);
    return value.map(link => {
        if (!link || typeof link !== 'object' || Array.isArray(link) ||
            Object.keys(link).some(key => !allowed.has(key)) ||
            ['id', 'from', 'to'].some(key => typeof link[key] !== 'string' || !/^[\w-]{1,128}$/.test(link[key])) ||
            link.from === link.to || ids.has(link.id) || pairs.has(link.from + ':' + link.to)) throw Error('Invalid relation');
        ids.add(link.id); pairs.add(link.from + ':' + link.to);
        const out: RelationData = { id: link.id, from: link.from, to: link.to };
        if (link.label !== undefined) {
            if (typeof link.label !== 'string') throw Error('Invalid relation label');
            const trimmed = link.label.trim().slice(0, 120);
            if (trimmed) out.label = trimmed;
        }
        if (link.cp1 !== undefined) {
            const o = validOffset(link.cp1);
            if (!o) throw Error('Invalid relation cp1');
            out.cp1 = o;
        }
        if (link.cp2 !== undefined) {
            const o = validOffset(link.cp2);
            if (!o) throw Error('Invalid relation cp2');
            out.cp2 = o;
        }
        if (link.lineStyle !== undefined) {
            if (link.lineStyle !== 'dashed' && link.lineStyle !== 'solid') throw Error('Invalid relation lineStyle');
            out.lineStyle = link.lineStyle;
        }
        if (link.arrow !== undefined) {
            if (link.arrow !== 'end' && link.arrow !== 'both' && link.arrow !== 'none') throw Error('Invalid relation arrow');
            out.arrow = link.arrow;
        }
        if (link.color !== undefined) {
            if (typeof link.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(link.color)) throw Error('Invalid relation color');
            out.color = link.color;
        }
        return out;
    });
}
/** Only standalone structural comments outside fenced code are metadata. */
export function extractRelations(markdown: string) {
    const raw: string[] = [], main: string[] = []; let fence = '';
    for (const line of markdown.split('\n')) {
        const delimiter = /^\s*(`{3,}|~{3,})/.exec(line);
        if (delimiter) { if (!fence) fence = delimiter[1][0]; else if (delimiter[1][0] === fence) fence = ''; }
        if (!fence && !delimiter && line.startsWith('<!-- mm:relations ')) raw.push(line);
        else main.push(line);
    }
    if (!raw.length) return {main:markdown,entries:[] as RelationData[],preserved:'',raw:''};
    const original = raw.join('\n');
    try {
        if (raw.length !== 1 || !raw[0].endsWith(' -->')) throw Error('Malformed relations');
        const meta = JSON.parse(raw[0].slice('<!-- mm:relations '.length,-4));
        if (!meta || meta.version !== 1 || Object.keys(meta).some(key=>!['version','links'].includes(key))) throw Error('Unknown relations');
        return {main:main.join('\n'),entries:validateRelations(meta.links),preserved:'',raw:original};
    } catch (_) { return {main:main.join('\n'),entries:[] as RelationData[],preserved:original,raw:original}; }
}
export function relationsMarkdown(links: RelationData[]) {
    return links.length ? '<!-- mm:relations ' + JSON.stringify({version:1,links}) + ' -->' : '';
}

function arrowHead(tip: { x: number; y: number }, from: { x: number; y: number }): string {
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    return `M ${tip.x} ${tip.y} L ${tip.x - ux * 9 - uy * 4} ${tip.y - uy * 9 + ux * 4} L ${tip.x - ux * 9 + uy * 4} ${tip.y - uy * 9 - ux * 4} Z`;
}

/** Attach to rectangle boundaries and keep the curve outside the node text. */
export function relationCurve(
    a: {x:number;y:number;width:number;height:number},
    b: {x:number;y:number;width:number;height:number},
    link?: Pick<RelationData, 'cp1' | 'cp2' | 'arrow'>
) {
    const ac = {x:a.x+a.width/2,y:a.y+a.height/2}, bc = {x:b.x+b.width/2,y:b.y+b.height/2};
    const dx = bc.x-ac.x, dy = bc.y-ac.y;
    let start: {x:number;y:number}, end: {x:number;y:number}, baseC1: {x:number;y:number}, baseC2: {x:number;y:number};
    if (Math.abs(dx) > Math.abs(dy)) {
        const s=dx>=0?1:-1, bend=Math.max(32,Math.abs(dx)/2);
        start={x:s>0?a.x+a.width:a.x,y:ac.y}; end={x:s>0?b.x:b.x+b.width,y:bc.y};
        baseC1={x:start.x+s*bend,y:start.y}; baseC2={x:end.x-s*bend,y:end.y};
    } else {
        const s=dy>=0?1:-1, bend=Math.max(32,Math.abs(dy)/2);
        start={x:ac.x,y:s>0?a.y+a.height:a.y}; end={x:bc.x,y:s>0?b.y:b.y+b.height};
        baseC1={x:start.x,y:start.y+s*bend}; baseC2={x:end.x,y:end.y-s*bend};
    }
    const c1 = { x: baseC1.x + (link?.cp1?.dx || 0), y: baseC1.y + (link?.cp1?.dy || 0) };
    const c2 = { x: baseC2.x + (link?.cp2?.dx || 0), y: baseC2.y + (link?.cp2?.dy || 0) };
    // Cubic Bezier midpoint at t = 0.5
    const mid = {
        x: 0.125 * start.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * end.x,
        y: 0.125 * start.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * end.y
    };
    const endArrow = link?.arrow === 'none' ? '' : arrowHead(end, c2);
    const startArrow = link?.arrow === 'both' ? arrowHead(start, c1) : '';
    return {
        path: `M ${start.x} ${start.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`,
        arrow: endArrow,
        startArrow,
        start, end, c1, c2, baseC1, baseC2, mid
    };
}
