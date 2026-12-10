// Temporary preview of the prep slip (not committed): renders sample slips to PNG in the scratchpad.
import { writeFileSync } from 'node:fs';
import { renderJob, previewPng } from './src/index';
import { PROFILES } from './test/fixtures';
const out = process.argv[2];
const samples: Record<string, { kind: 'kitchen_ticket' | 'bar_ticket'; data: any }> = {
  '1-kitchen': { kind: 'kitchen_ticket', data: { title: 'Kitchen', orderRef: 'T1-000214', time: '19:42', date: '9 Dec', till: 'Till 1', takenBy: 'ZZ', holderName: 'ZZ TEST Child', bandCode: 'PI1-8NJZGF', allergiesMedical: 'Peanuts, sesame',
    lines: [ { qty: 2, name: 'Cheeseburger (Extra cheese, No onions)', dishName: 'Cheeseburger', options: ['Extra cheese', 'No onions'] }, { qty: 1, name: 'Margherita Pizza', note: 'Cut into 8 slices' }, { qty: 1, name: 'Chicken Nuggets (Large)', dishName: 'Chicken Nuggets', options: ['Large'] } ],
    orderNote: 'Bring everything out together, please.' } },
  '2-bar': { kind: 'bar_ticket', data: { title: 'Bar', orderRef: 'T1-000214', time: '19:42', date: '9 Dec', till: 'Till 1', takenBy: 'ZZ', holderName: 'ZZ TEST Child', bandCode: 'PI1-8NJZGF',
    lines: [ { qty: 2, name: 'Mango Smoothie (No sugar)', dishName: 'Mango Smoothie', options: ['No sugar'] }, { qty: 1, name: 'Iced Latte' }, { qty: 10, name: 'Water' } ] } },
  '3-guest-one-drink': { kind: 'bar_ticket', data: { title: 'Bar', orderRef: 'T2-000031', time: '11:05', date: '10 Dec', till: 'Till 2', takenBy: 'ZZ', guestOrder: true, lines: [ { qty: 1, name: 'Coke' } ] } },
};
for (const [name, job] of Object.entries(samples)) {
  for (const profile of ['escpos576', 'escpos512']) {
    const r = renderJob(job as any, { device: PROFILES[profile]!, templates: [] });
    if (profile === 'escpos576') writeFileSync(`${out}/${name}.png`, previewPng(r.bitmap));
    const texts = r.layout.items.filter((i: any) => i.k === 'text');
    const rows = new Map<string, number>(); for (const t of texts as any[]) rows.set(t.text, (rows.get(t.text) ?? 0) + 1);
    console.log(name, profile, `${r.bitmap.width}x${r.bitmap.height} dots = ${Math.round(r.bitmap.height / 8)} mm`, 'overflow', r.overflow.length, '| lines:', (texts as any[]).map((t) => t.text).join(' / ').slice(0, 260));
  }
}
