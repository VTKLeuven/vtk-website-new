'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { Empty, FoldGroup, Group, GroupTitle, Panel, SegButtons, Toolbar } from '@/components/kit';
import type { IconName } from '@/components/logistics-icon';
import type { RequestKind } from '@/components/request-rows';

export type RequestItem = { key: string; kinds: RequestKind[]; node: ReactNode };
export type RequestGroup = { key: string; title: string; note?: string; items: RequestItem[] };

const KINDS: Array<{ key: RequestKind; icon: IconName; nl: string; en: string }> = [
  { key: 'material', icon: 'material', nl: 'Materiaal', en: 'Equipment' },
  { key: 'flesserke', icon: 'bottle', nl: 'Flesserke', en: 'Flesserke' },
  { key: 'transport', icon: 'van', nl: 'Transport', en: 'Transport' },
];

/**
 * Materiaal, drank en ritten in één lijst op datum, met een filter erboven.
 *
 * Drie lijsten onder elkaar, elk met een eigen "Afgelopen", zetten de rit van
 * vandaag onder het materiaal van volgende maand. De rijen zelf rendert de
 * server; hier gaat enkel het filteren.
 */
export function RequestList({ groups, past, en }: { groups: RequestGroup[]; past: RequestGroup[]; en: boolean }) {
  const [filter, setFilter] = useState<'all' | RequestKind>('all');

  const count = (list: RequestGroup[], kind: 'all' | RequestKind) =>
    list.reduce((sum, group) => sum + group.items.filter((item) => kind === 'all' || item.kinds.includes(kind)).length, 0);
  const keep = (list: RequestGroup[]) =>
    list
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => filter === 'all' || item.kinds.includes(filter)),
      }))
      .filter((group) => group.items.length > 0);

  const kinds = KINDS.filter((kind) => count(groups, kind.key) + count(past, kind.key) > 0);
  const shown = keep(groups);
  const shownPast = keep(past);

  const rows = (group: RequestGroup) => (
    <Panel>
      {group.items.map((item) => (
        <Fragment key={item.key}>{item.node}</Fragment>
      ))}
    </Panel>
  );

  return (
    <>
      {kinds.length > 1 ? (
        <Toolbar>
          <SegButtons
            label={en ? 'Which requests' : 'Welke aanvragen'}
            active={filter}
            onChange={setFilter}
            items={[
              { key: 'all', label: en ? 'All' : 'Alles', count: count(groups, 'all') },
              ...kinds.map((kind) => ({
                key: kind.key,
                label: en ? kind.en : kind.nl,
                icon: kind.icon,
                count: count(groups, kind.key),
              })),
            ]}
          />
        </Toolbar>
      ) : null}

      {shown.length === 0 ? (
        <Empty>{en ? 'No current requests.' : 'Geen lopende aanvragen.'}</Empty>
      ) : (
        shown.map((group) => (
          <Group key={group.key} labelledBy={`groep-${group.key}`}>
            <GroupTitle
              id={`groep-${group.key}`}
              title={group.title}
              note={group.note}
              count={group.key === 'out' ? group.items.length : undefined}
            />
            {rows(group)}
          </Group>
        ))
      )}

      {shownPast.length > 0 ? (
        <FoldGroup title={en ? 'Past' : 'Afgelopen'} count={count(shownPast, 'all')}>
          {shownPast.map((month) => (
            <div key={month.key} className="kit-group">
              <h3 className="kit-month-title">{month.title}</h3>
              {rows(month)}
            </div>
          ))}
        </FoldGroup>
      ) : null}
    </>
  );
}
