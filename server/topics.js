/**
 * High School Debate Event Classifier & NSDA Topic/Resolution Mapper (2023–2027)
 * Maps Tabroom event names/types + tournament dates to canonical event families and debate resolutions.
 */

export function classifyEventFamily(name = '', abbr = '', type = '') {
  const n = `${name} ${abbr}`.toLowerCase();
  const t = (type || '').toLowerCase();

  // Explicit debate event matching
  if (/\b(public\s*forum|pf|pfd|pufo)\b/.test(n) || t === 'pf') return 'PF';
  if (/\b(lincoln[\s-]*douglas|ld|ldd)\b/.test(n) || t === 'ld') return 'LD';
  if (/\b(policy|cx|cross[\s-]*ex|cross\s*examination)\b/.test(n) || t === 'policy') return 'CX';
  if (/\b(congress|congressional|senate|house)\b/.test(n) || t === 'congress') return 'Congress';
  if (/\b(world\s*schools|worlds\s*debate|wsd|wsdc)\b/.test(n) || t === 'wsdc') return 'WSD';
  if (/\b(parli|parliamentary|npda|apda|bp|british\s*parli)\b/.test(n)) return 'Parli';
  if (/\b(big\s*questions|bq)\b/.test(n)) return 'BQ';
  if (/\b(pro\s*con|debate|spar)\b/.test(n) || t === 'debate') return 'Debate';

  return 'Speech';
}

export function isDebateFamily(family) {
  return family !== 'Speech';
}

const PF_TOPICS = [
  // 2023-2024
  { from: '2023-08-01', to: '2023-10-31', label: 'PF Sep/Oct 2023', resolution: 'Resolved: The United States federal government should substantially increase its military presence in the Arctic.' },
  { from: '2023-11-01', to: '2023-12-31', label: 'PF Nov/Dec 2023', resolution: 'Resolved: The United States federal government should forgive all federal student loan debt.' },
  { from: '2024-01-01', to: '2024-01-31', label: 'PF Jan 2024', resolution: 'Resolved: The United States federal government should repeal Section 230 of the Communications Decency Act.' },
  { from: '2024-02-01', to: '2024-02-29', label: 'PF Feb 2024', resolution: 'Resolved: The United States federal government should ban single-use plastics.' },
  { from: '2024-03-01', to: '2024-03-31', label: 'PF Mar 2024', resolution: 'Resolved: In the United States, the benefits of the use of generative artificial intelligence in education outweigh the harms.' },
  { from: '2024-04-01', to: '2024-05-15', label: 'PF Apr 2024', resolution: 'Resolved: The United States federal government should ban the collection of personal data through biometric recognition technology.' },
  { from: '2024-05-16', to: '2024-07-31', label: 'PF Nationals 2024', resolution: 'Resolved: The United States should adopt a wealth tax.' },
  // 2024-2025
  { from: '2024-08-01', to: '2024-10-31', label: 'PF Sep/Oct 2024', resolution: 'Resolved: The United States federal government should substantially expand its surveillance infrastructure along its southern border.' },
  { from: '2024-11-01', to: '2024-12-31', label: 'PF Nov/Dec 2024', resolution: 'Resolved: The United States should substantially reduce its military support of Taiwan.' },
  { from: '2025-01-01', to: '2025-01-31', label: 'PF Jan 2025', resolution: 'Resolved: The African Union should grant diplomatic recognition to the Republic of Somaliland as an independent state.' },
  { from: '2025-02-01', to: '2025-02-28', label: 'PF Feb 2025', resolution: 'Resolved: The United States should accede to the Rome Statute of the International Criminal Court.' },
  { from: '2025-03-01', to: '2025-03-31', label: 'PF Mar 2025', resolution: 'Resolved: The United States federal government should substantially expand its investment in high-speed rail.' },
  { from: '2025-04-01', to: '2025-05-15', label: 'PF Apr 2025', resolution: 'Resolved: The United States federal government should implement a carbon border adjustment mechanism.' },
  { from: '2025-05-16', to: '2025-07-31', label: 'PF Nationals 2025', resolution: 'Resolved: The United States should establish a comprehensive national data privacy law.' },
  // 2025-2026
  { from: '2025-08-01', to: '2025-10-31', label: 'PF Sep/Oct 2025', resolution: 'Resolved: The United Kingdom should rejoin the European Union.' },
  { from: '2025-11-01', to: '2025-12-31', label: 'PF Nov/Dec 2025', resolution: 'Resolved: The United States federal government should require technology companies to provide lawful access to encrypted communications.' },
  { from: '2026-01-01', to: '2026-02-28', label: 'PF Jan/Feb 2026', resolution: 'Resolved: The People’s Republic of China should substantially reduce its state subsidies for domestic industries.' },
  { from: '2026-03-01', to: '2026-04-30', label: 'PF Mar/Apr 2026', resolution: 'Resolved: The United States federal government should ban the use of autonomous weapons systems.' },
  { from: '2026-05-01', to: '2026-07-31', label: 'PF Nationals 2026', resolution: 'NSDA 2026 National Tournament Public Forum Topic' },
  // 2026-2027
  { from: '2026-08-01', to: '2026-10-31', label: 'PF Sep/Oct 2026', resolution: 'Resolved: The United States federal government should enact a moratorium on hyperscale data center construction.' },
  { from: '2026-11-01', to: '2026-12-31', label: 'PF Nov/Dec 2026', resolution: 'Resolved: European members of the North Atlantic Treaty Organization should ratify the Treaty on the Prohibition of Nuclear Weapons.' },
  { from: '2027-01-01', to: '2027-01-31', label: 'PF Jan 2027', resolution: 'Resolved: In the United States, the benefits of big box retailers outweigh the harms.' },
];

const LD_TOPICS = [
  // 2023-2024
  { from: '2023-08-01', to: '2023-10-31', label: 'LD Sep/Oct 2023', resolution: 'Resolved: The United States ought to guarantee the right to housing.' },
  { from: '2023-11-01', to: '2023-12-31', label: 'LD Nov/Dec 2023', resolution: 'Resolved: The United States ought to prohibit the extraction of fossil fuels from federal public lands and waters.' },
  { from: '2024-01-01', to: '2024-02-29', label: 'LD Jan/Feb 2024', resolution: 'Resolved: The United States ought to substantially reduce its military presence in the West Asia-North Africa region.' },
  { from: '2024-03-01', to: '2024-04-30', label: 'LD Mar/Apr 2024', resolution: 'Resolved: A primary objective of the United States criminal justice system ought to be rehabilitation.' },
  { from: '2024-05-01', to: '2024-07-31', label: 'LD Nationals 2024', resolution: 'Resolved: The United States ought to abolish the death penalty.' },
  // 2024-2025
  { from: '2024-08-01', to: '2024-10-31', label: 'LD Sep/Oct 2024', resolution: 'Resolved: The United States ought to require that workers receive a living wage.' },
  { from: '2024-11-01', to: '2024-12-31', label: 'LD Nov/Dec 2024', resolution: 'Resolved: The United States ought to adopt a wealth tax.' },
  { from: '2025-01-01', to: '2025-02-28', label: 'LD Jan/Feb 2025', resolution: 'Resolved: The United States ought to become party to the United Nations Convention on the Law of the Sea and/or the Rome Statute of the International Criminal Court.' },
  { from: '2025-03-01', to: '2025-04-30', label: 'LD Mar/Apr 2025', resolution: 'Resolved: The development of Artificial General Intelligence is immoral.' },
  { from: '2025-05-01', to: '2025-07-31', label: 'LD Nationals 2025', resolution: 'Resolved: A just society ought to prioritize public health over individual privacy.' },
  // 2025-2026
  { from: '2025-08-01', to: '2025-10-31', label: 'LD Sep/Oct 2025', resolution: 'Resolved: In the United States criminal justice system, plea bargaining is just.' },
  { from: '2025-11-01', to: '2025-12-31', label: 'LD Nov/Dec 2025', resolution: 'Resolved: The United States ought to rewild substantial tracts of land.' },
  { from: '2026-01-01', to: '2026-02-28', label: 'LD Jan/Feb 2026', resolution: 'Resolved: The possession of nuclear weapons is immoral.' },
  { from: '2026-03-01', to: '2026-04-30', label: 'LD Mar/Apr 2026', resolution: 'Resolved: The United States ought to guarantee universal basic income.' },
  { from: '2026-05-01', to: '2026-07-31', label: 'LD Nationals 2026', resolution: 'NSDA 2026 National Tournament Lincoln-Douglas Topic' },
  // 2026-2027
  { from: '2026-08-01', to: '2026-10-31', label: 'LD Sep/Oct 2026', resolution: 'Resolved: Outer space colonization is a moral imperative.' },
  { from: '2026-11-01', to: '2026-12-31', label: 'LD Nov/Dec 2026', resolution: 'Resolved: De-extinction is unethical.' },
  { from: '2027-01-01', to: '2027-02-28', label: 'LD Jan/Feb 2027', resolution: 'Resolved: The use of artificial intelligence for offensive military operations is immoral.' },
];

const CX_TOPICS = [
  { from: '2023-08-01', to: '2024-07-31', label: 'Policy 2023–24 (Fiscal Redistribution)', resolution: 'Resolved: The United States federal government should substantially increase fiscal redistribution in the United States by adopting a federal jobs guarantee, expanding Social Security, and/or providing a basic income.' },
  { from: '2024-08-01', to: '2025-07-31', label: 'Policy 2024–25 (Intellectual Property)', resolution: 'Resolved: The United States federal government should significantly strengthen its protection of domestic intellectual property rights in copyrights, patents, and/or trademarks.' },
  { from: '2025-08-01', to: '2026-07-31', label: 'Policy 2025–26 (The Arctic)', resolution: 'Resolved: The United States federal government should significantly increase its exploration and/or development of the Arctic.' },
  { from: '2026-08-01', to: '2027-07-31', label: 'Policy 2026–27 (National Health Insurance)', resolution: 'Resolved: The United States federal government should establish national health insurance in the United States.' },
];

export function resolveDebateTopic(eventFamily, dateStr, eventName = '') {
  const isoDate = (dateStr || '').slice(0, 10);
  const evLower = (eventName || '').toLowerCase();

  // Check if event name explicitly specifies a topic window (e.g. "Open LD Sept-Oct")
  const year = isoDate ? parseInt(isoDate.slice(0, 4), 10) : new Date().getFullYear();
  let effectiveDate = isoDate || `${year}-11-15`;
  if (evLower.includes('sept-oct') || evLower.includes('sep-oct') || evLower.includes('sep/oct')) {
    effectiveDate = `${year}-09-15`;
  } else if (evLower.includes('nov-dec') || evLower.includes('nov/dec')) {
    effectiveDate = `${year}-11-15`;
  } else if (evLower.includes('jan-feb') || evLower.includes('jan/feb')) {
    effectiveDate = `${year}-01-15`;
  } else if (evLower.includes('mar-apr') || evLower.includes('mar/apr')) {
    effectiveDate = `${year}-03-15`;
  }

  const lookup = (list) => {
    for (const item of list) {
      if (effectiveDate >= item.from && effectiveDate <= item.to) {
        return { label: item.label, resolution: item.resolution };
      }
    }
    return null;
  };

  if (eventFamily === 'PF') {
    return lookup(PF_TOPICS) || { label: `PF (${effectiveDate.slice(0, 7)})`, resolution: 'Public Forum Debate Resolution' };
  }
  if (eventFamily === 'LD') {
    return lookup(LD_TOPICS) || { label: `LD (${effectiveDate.slice(0, 7)})`, resolution: 'Lincoln-Douglas Debate Resolution' };
  }
  if (eventFamily === 'CX') {
    return lookup(CX_TOPICS) || { label: `Policy (${effectiveDate.slice(0, 4)})`, resolution: 'High School Policy Debate Resolution' };
  }
  if (eventFamily === 'Congress') {
    return { label: `Congress Docket (${effectiveDate.slice(0, 7)})`, resolution: 'Congressional Debate Legislation Docket (Bills & Resolutions)' };
  }
  if (eventFamily === 'WSD') {
    return { label: `World Schools (${effectiveDate.slice(0, 7)})`, resolution: 'World Schools Debate Prepared & Impromptu Motions' };
  }
  if (eventFamily === 'Parli') {
    return { label: `Parliamentary (${effectiveDate.slice(0, 7)})`, resolution: 'Impromptu Parliamentary Debate Motions' };
  }
  if (eventFamily === 'BQ') {
    return { label: `Big Questions (${effectiveDate.slice(0, 4)})`, resolution: 'NSDA Big Questions Debate Resolution' };
  }
  return { label: `${eventFamily} (${effectiveDate.slice(0, 7)})`, resolution: `${eventName || eventFamily} Topic` };
}
