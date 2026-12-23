import JSZip from 'jszip';

export interface XMindSheetInput {
  id: string;
  title: string;
  root: any;
  relations?: Array<{ id: string; from: string; to: string; label?: string }>;
  boundaries?: Array<{ id: string; members: string[]; title?: string }>;
  summaries?: Array<{ id: string; members: string[]; root: any }>;
}

function convertTopic(node: any): any {
  const data = node?.data || node || {};
  const id = typeof node?.getId === 'function' ? node.getId() : (data.id || `t-${Math.random().toString(36).slice(2, 10)}`);
  const topic: any = {
    id: String(id),
    title: String(data.text || '').trim() || ' ',
  };
  if (data.note) {
    topic.notes = { plain: { content: String(data.note) } };
  }
  const children = (node?.children || data.children || []).filter((c: any) => !c?.virtualSource);
  if (children.length) {
    topic.children = { attached: children.map(convertTopic) };
  }
  return topic;
}

/** Build XMind Zen JSON sheet structure compatible with XMind & Tencent Docs import. */
export function buildXMindContent(sheets: XMindSheetInput[]): any[] {
  return sheets.map((sheet, idx) => {
    const rootTopic = convertTopic(sheet.root);
    const out: any = {
      id: sheet.id || `sheet-${idx + 1}`,
      class: 'sheet',
      title: sheet.title || `Canvas ${idx + 1}`,
      rootTopic,
    };
    if (sheet.relations?.length) {
      out.relationships = sheet.relations.map(link => ({
        id: link.id,
        end1Id: link.from,
        end2Id: link.to,
        ...(link.label ? { title: link.label } : {})
      }));
    }
    if (sheet.boundaries?.length) {
      const parentMap = new Map<string, { parent: any; index: number }>();
      const indexTree = (t: any) => {
        const list = t.children?.attached || [];
        list.forEach((child: any, i: number) => {
          parentMap.set(child.id, { parent: t, index: i });
          indexTree(child);
        });
      };
      indexTree(rootTopic);
      for (const b of sheet.boundaries) {
        const mapped = b.members.map(m => parentMap.get(m)).filter(Boolean) as Array<{ parent: any; index: number }>;
        if (!mapped.length) continue;
        const parent = mapped[0].parent;
        if (mapped.every(m => m.parent === parent)) {
          const indices = mapped.map(m => m.index).sort((a, b2) => a - b2);
          parent.boundaries = parent.boundaries || [];
          parent.boundaries.push({
            id: b.id,
            range: `(${indices[0]},${indices[indices.length - 1]})`,
            ...(b.title ? { title: b.title } : {})
          });
        }
      }
    }
    return out;
  });
}

/** Package sheets into a valid `.xmind` ZIP Blob. */
export async function exportXMindBlob(sheets: XMindSheetInput[]): Promise<Blob> {
  const zip = new JSZip();
  const content = buildXMindContent(sheets);
  zip.file('content.json', JSON.stringify(content, null, 2));
  zip.file('metadata.json', JSON.stringify({
    creator: { name: 'Obsidian Enhancing Mindmap', version: '0.2.6' },
    activeSheetId: content[0]?.id || 'sheet-1'
  }, null, 2));
  zip.file('manifest.json', JSON.stringify({
    'file-entries': {
      'content.json': {},
      'metadata.json': {}
    }
  }, null, 2));
  return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
