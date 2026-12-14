/**
 * resume-pdf.js
 * Generateur PDF A4 natif en Node.js pur (zero dependance externe)
 * Produit un CV bilingue (FR / EN) propre, lisible par les ATS et fidele aux donnees SQLite.
 */

const WIN_ANSI_EXTRAS = new Map([
  [0x20AC, 0x80], // €
  [0x201A, 0x82], // ‚
  [0x0192, 0x83], // ƒ
  [0x201E, 0x84], // „
  [0x2026, 0x85], // …
  [0x2020, 0x86], // †
  [0x2021, 0x87], // ‡
  [0x02C6, 0x88], // ˆ
  [0x2030, 0x89], // ‰
  [0x0160, 0x8A], // Š
  [0x2039, 0x8B], // ‹
  [0x0152, 0x8C], // Œ
  [0x017D, 0x8E], // Ž
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201C, 0x93], // “
  [0x201D, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x02DC, 0x98], // ˜
  [0x2122, 0x99], // ™
  [0x0161, 0x9A], // š
  [0x203A, 0x9B], // ›
  [0x0153, 0x9C], // œ
  [0x017E, 0x9E], // ž
  [0x0178, 0x9F]  // Ÿ
]);

// Table approx. des largeurs Helvetica (en milliemes d'em) pour un retour a la ligne precis
const NARROW_CHARS = new Set(" iIljft.,:;!'|()[]{}1");
const SEMI_NARROW_CHARS = new Set("r-/`\"\\");
const WIDE_CHARS = new Set("mwMWGOQD@%&");
const UPPER_CHARS = new Set("ABCDEFGHKLMNOPQRSTUVWXYZ");

function charWidthUnits(ch, isBold) {
  let w;
  if (ch === ' ') w = 278;
  else if (NARROW_CHARS.has(ch)) w = 290;
  else if (SEMI_NARROW_CHARS.has(ch)) w = 360;
  else if (WIDE_CHARS.has(ch)) w = 820;
  else if (UPPER_CHARS.has(ch)) w = 680;
  else w = 535;
  return isBold ? w * 1.06 : w;
}

function measureTextWidth(text, fontSize, isBold = false) {
  let units = 0;
  for (const ch of String(text || '')) {
    units += charWidthUnits(ch, isBold);
  }
  return (units / 1000) * fontSize;
}

function encodeWinAnsiHex(text) {
  const bytes = [];
  for (const ch of String(text || '')) {
    const code = ch.codePointAt(0);
    if (code >= 0x20 && code <= 0x7E) {
      bytes.push(code);
    } else if (code >= 0xA0 && code <= 0xFF) {
      bytes.push(code);
    } else if (WIN_ANSI_EXTRAS.has(code)) {
      bytes.push(WIN_ANSI_EXTRAS.get(code));
    } else if (code === 0x202F || code === 0x00A0) {
      bytes.push(0x20);
    } else {
      bytes.push(0x3F); // '?' fallback
    }
  }
  return `<${Buffer.from(bytes).toString('hex')}>`;
}

function wrapText(text, maxWidth, fontSize, isBold = false) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (measureTextWidth(candidate, fontSize, isBold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (measureTextWidth(word, fontSize, isBold) <= maxWidth) {
        current = word;
      } else {
        // Coupure de mot tres long si necessaire
        let slice = '';
        for (const ch of word) {
          if (measureTextWidth(slice + ch, fontSize, isBold) > maxWidth && slice) {
            lines.push(slice);
            slice = ch;
          } else {
            slice += ch;
          }
        }
        current = slice;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pick(obj, field, isEn) {
  if (!obj) return '';
  if (isEn) {
    const enVal = obj[`${field}_en`];
    if (enVal !== undefined && enVal !== null && String(enVal).trim() !== '') {
      return enVal;
    }
  }
  return obj[field] ?? '';
}

function pickList(obj, field, isEn) {
  const val = pick(obj, field, isEn);
  return Array.isArray(val) ? val : [];
}

const SKILL_CATEGORY_LABELS = {
  fr: {
    'SAP & ERP': 'SAP & ERP',
    'Frontend': 'Frontend & Desktop',
    'Backend & Languages': 'Backend & Langages',
    'Databases & Storage': 'Bases de Données',
    'Systems & Infrastructure': 'Systèmes & Réseaux',
    'DevOps & Deployment': 'DevOps & Déploiement'
  },
  en: {
    'SAP & ERP': 'SAP & ERP',
    'Frontend': 'Frontend & Desktop',
    'Backend & Languages': 'Backend & Languages',
    'Databases & Storage': 'Databases & Storage',
    'Systems & Infrastructure': 'Systems & Infrastructure',
    'DevOps & Deployment': 'DevOps & Deployment'
  }
};

function generateResumePdf(portfolioData, lang = 'fr') {
  const isEn = String(lang).toLowerCase() === 'en';
  const labels = isEn
    ? {
        summary: 'PROFESSIONAL SUMMARY',
        experience: 'PROFESSIONAL EXPERIENCE',
        skills: 'SKILLS & TOOLS',
        education: 'EDUCATION & CERTIFICATIONS',
        footerTitle: 'Resume'
      }
    : {
        summary: 'SYNTHÈSE PROFESSIONNELLE',
        experience: 'PARCOURS PROFESSIONNEL',
        skills: 'COMPÉTENCES & OUTILS',
        education: 'FORMATIONS & CERTIFICATIONS',
        footerTitle: 'Curriculum Vitae'
      };

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 42;
  const TOP_Y = PAGE_H - 42;
  const BOTTOM_Y = 46;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const pages = [];
  let currentPage = null;
  let y = TOP_Y;

  function newPage() {
    currentPage = { ops: [], links: [] };
    pages.push(currentPage);
    y = TOP_Y;
  }

  function ensureSpace(neededHeight) {
    if (y - neededHeight < BOTTOM_Y) {
      newPage();
      return true;
    }
    return false;
  }

  function setFillRgb(r, g, b) {
    currentPage.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
  }

  function setStrokeRgb(r, g, b) {
    currentPage.ops.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`);
  }

  function drawRect(x, rectY, w, h, fillRgb, strokeRgb = null) {
    if (fillRgb) setFillRgb(...fillRgb);
    if (strokeRgb) {
      setStrokeRgb(...strokeRgb);
      currentPage.ops.push('0.6 w');
    }
    currentPage.ops.push(
      `${x.toFixed(2)} ${rectY.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S'}`
    );
  }

  function drawLine(x1, y1, x2, y2, rgb, width = 0.75) {
    setStrokeRgb(...rgb);
    currentPage.ops.push(`${width.toFixed(2)} w`);
    currentPage.ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  function drawText(text, x, textY, { font = 'F1', size = 10, color = [0.118, 0.161, 0.231] } = {}) {
    setFillRgb(...color);
    currentPage.ops.push(`BT /${font} ${size.toFixed(2)} Tf ${x.toFixed(2)} ${textY.toFixed(2)} Td ${encodeWinAnsiHex(text)} Tj ET`);
  }

  function addLinkAnnotation(x, rectY, w, h, uri) {
    if (!uri) return;
    currentPage.links.push({
      rect: [x, rectY, x + w, rectY + h],
      uri: String(uri)
    });
  }

  function drawSectionHeading(title) {
    ensureSpace(34);
    y -= 6;
    drawText(title, MARGIN_X, y, { font: 'F2', size: 10.5, color: [0.145, 0.388, 0.922] });
    y -= 5;
    drawLine(MARGIN_X, y, PAGE_W - MARGIN_X, y, [0.82, 0.87, 0.96], 0.9);
    y -= 14;
  }

  // Palette RGB (0..1)
  const DARK_TEXT = [0.059, 0.090, 0.165];   // #0f172a
  const BODY_TEXT = [0.200, 0.255, 0.333];   // #334155
  const MUTED_TEXT = [0.392, 0.455, 0.545];  // #64748b
  const BLUE_ACCENT = [0.145, 0.388, 0.922]; // #2563eb
  const HEADER_BG = [0.949, 0.969, 0.996];   // #f2f7fe
  const HEADER_BORDER = [0.800, 0.867, 0.976];

  newPage();

  const profile = portfolioData.profile || {};
  const name = profile.name || 'Walid Djellali';
  const title = pick(profile, 'title', isEn);
  const location = pick(profile, 'location', isEn);
  const phone = profile.phone || '';
  const email = profile.email || '';
  const linkedin = profile.linkedin || 'https://www.linkedin.com/in/waliddjellali/';
  const github = profile.github || 'https://github.com/Waliddjla';
  const bio = pick(profile, 'bio', isEn);

  // ── 1. EN-TÊTE DU CV ───────────────────────────────────────────
  const headerH = 82;
  const headerBottomY = y - headerH;
  drawRect(MARGIN_X, headerBottomY, CONTENT_W, headerH, HEADER_BG, HEADER_BORDER);
  drawRect(MARGIN_X, headerBottomY, 4.5, headerH, BLUE_ACCENT);

  const hx = MARGIN_X + 16;
  let hy = y - 24;
  drawText(name, hx, hy, { font: 'F2', size: 20, color: DARK_TEXT });
  hy -= 18;
  drawText(title, hx, hy, { font: 'F2', size: 10.5, color: BLUE_ACCENT });
  hy -= 16;

  // Ligne coordonnées + liens cliquables
  const contactParts = [location, phone, email].filter(Boolean).join('  •  ');
  drawText(contactParts, hx, hy, { font: 'F1', size: 8.8, color: BODY_TEXT });
  if (email) {
    const prefix = [location, phone].filter(Boolean).join('  •  ');
    const prefixW = prefix ? measureTextWidth(`${prefix}  •  `, 8.8) : 0;
    const emailW = measureTextWidth(email, 8.8);
    addLinkAnnotation(hx + prefixW, hy - 2, emailW, 11, `mailto:${email}`);
  }

  hy -= 13;
  const liLabel = 'linkedin.com/in/waliddjellali';
  const ghLabel = 'github.com/Waliddjla';
  drawText(liLabel, hx, hy, { font: 'F2', size: 8.5, color: BLUE_ACCENT });
  const liW = measureTextWidth(liLabel, 8.5, true);
  addLinkAnnotation(hx, hy - 2, liW, 11, linkedin);

  const sepX = hx + liW + 6;
  drawText('•', sepX, hy, { font: 'F1', size: 8.5, color: MUTED_TEXT });
  const ghX = sepX + 12;
  drawText(ghLabel, ghX, hy, { font: 'F2', size: 8.5, color: BODY_TEXT });
  const ghW = measureTextWidth(ghLabel, 8.5, true);
  addLinkAnnotation(ghX, hy - 2, ghW, 11, github);

  y = headerBottomY - 14;

  // ── 2. SYNTHÈSE PROFESSIONNELLE ────────────────────────────────
  if (bio) {
    drawSectionHeading(labels.summary);
    const bioLines = wrapText(bio, CONTENT_W, 9.5, false);
    for (const line of bioLines) {
      ensureSpace(14);
      drawText(line, MARGIN_X, y, { font: 'F1', size: 9.5, color: BODY_TEXT });
      y -= 13.5;
    }
    y -= 6;
  }

  // ── 3. PARCOURS PROFESSIONNEL ──────────────────────────────────
  const experiences = portfolioData.experiences || [];
  if (experiences.length > 0) {
    drawSectionHeading(labels.experience);

    for (const exp of experiences) {
      const role = pick(exp, 'role', isEn);
      const company = exp.company || '';
      const period = pick(exp, 'period', isEn);
      const desc = pick(exp, 'description', isEn);
      const bullets = pickList(exp, 'bullets', isEn);

      const descLines = desc ? wrapText(desc, CONTENT_W - 10, 8.8, false) : [];
      const firstBulletLines = bullets.length > 0 ? wrapText(bullets[0], CONTENT_W - 22, 8.8, false) : [];
      const minBlockHeight = 20 + descLines.length * 12 + firstBulletLines.length * 12;
      ensureSpace(minBlockHeight);

      const blockStartY = y + 3;
      const roleHeader = `${role} — ${company}`;
      drawText(roleHeader, MARGIN_X + 10, y, { font: 'F2', size: 10.2, color: DARK_TEXT });
      if (period) {
        const periodW = measureTextWidth(period, 8.8, true);
        drawText(period, PAGE_W - MARGIN_X - periodW, y, { font: 'F2', size: 8.8, color: BLUE_ACCENT });
      }
      y -= 13;

      for (const dl of descLines) {
        ensureSpace(13);
        drawText(dl, MARGIN_X + 10, y, { font: 'F3', size: 8.8, color: MUTED_TEXT });
        y -= 12;
      }

      for (const bullet of bullets) {
        const bLines = wrapText(bullet, CONTENT_W - 22, 8.8, false);
        ensureSpace(bLines.length * 12 + 2);
        bLines.forEach((bl, bIdx) => {
          if (bIdx === 0) {
            drawText('•', MARGIN_X + 12, y, { font: 'F2', size: 9, color: BLUE_ACCENT });
          }
          drawText(bl, MARGIN_X + 21, y, { font: 'F1', size: 8.8, color: BODY_TEXT });
          y -= 12;
        });
      }

      // Barre verticale gauche sur la derniere portion de l'experience sur cette page
      const barBottomY = Math.max(y + 6, BOTTOM_Y);
      const barTopY = Math.min(blockStartY + 5, TOP_Y);
      if (barTopY > barBottomY) {
        drawLine(MARGIN_X + 2, barTopY, MARGIN_X + 2, barBottomY, BLUE_ACCENT, 1.5);
      }

      y -= 8;
    }
  }

  // ── 4. COMPÉTENCES & OUTILS (GROUPÉES PAR CATÉGORIE) ───────────
  const skills = portfolioData.skills || [];
  if (skills.length > 0) {
    drawSectionHeading(labels.skills);

    const grouped = new Map();
    for (const s of skills) {
      const cat = s.category || 'Other';
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat).push(pick(s, 'name', isEn));
    }

    const catMap = SKILL_CATEGORY_LABELS[isEn ? 'en' : 'fr'];
    const labelColW = 138;
    const valueColW = CONTENT_W - labelColW;

    for (const [cat, items] of grouped.entries()) {
      const catLabel = `${catMap[cat] || cat} :`;
      const joined = items.filter(Boolean).join('  •  ');
      const valLines = wrapText(joined, valueColW, 8.8, false);
      ensureSpace(valLines.length * 12.5 + 4);

      drawText(catLabel, MARGIN_X, y, { font: 'F2', size: 8.8, color: DARK_TEXT });
      for (const vl of valLines) {
        drawText(vl, MARGIN_X + labelColW, y, { font: 'F1', size: 8.8, color: BODY_TEXT });
        y -= 12.5;
      }
      y -= 3;
    }
    y -= 6;
  }

  // ── 5. FORMATIONS & CERTIFICATIONS ─────────────────────────────
  const education = portfolioData.education || [];
  if (education.length > 0) {
    drawSectionHeading(labels.education);

    for (const edu of education) {
      const degree = pick(edu, 'degree', isEn);
      const institution = edu.institution || '';
      const period = edu.period || '';
      const details = pick(edu, 'details', isEn);

      const degreeLines = wrapText(degree, CONTENT_W - 85, 9.5, true);
      const detailLines = details ? wrapText(details, CONTENT_W - 10, 8.5, false) : [];
      ensureSpace(degreeLines.length * 13 + detailLines.length * 11.5 + 22);

      degreeLines.forEach((dl, idx) => {
        drawText(dl, MARGIN_X + 8, y, { font: 'F2', size: 9.5, color: DARK_TEXT });
        if (idx === 0 && period) {
          const pW = measureTextWidth(period, 8.8, true);
          drawText(period, PAGE_W - MARGIN_X - pW, y, { font: 'F2', size: 8.8, color: BLUE_ACCENT });
        }
        y -= 12.5;
      });

      if (institution) {
        drawText(institution, MARGIN_X + 8, y, { font: 'F3', size: 8.8, color: MUTED_TEXT });
        y -= 12;
      }

      for (const dtl of detailLines) {
        drawText(dtl, MARGIN_X + 8, y, { font: 'F1', size: 8.5, color: BODY_TEXT });
        y -= 11.5;
      }
      y -= 6;
    }
  }

  // ── PIED DE PAGE SUR CHAQUE PAGE ───────────────────────────────
  const totalPages = pages.length;
  pages.forEach((page, idx) => {
    currentPage = page;
    drawLine(MARGIN_X, 34, PAGE_W - MARGIN_X, 34, [0.88, 0.91, 0.95], 0.6);
    const leftFooter = `${name} — ${labels.footerTitle}`;
    const rightFooter = `Page ${idx + 1} / ${totalPages}`;
    drawText(leftFooter, MARGIN_X, 22, { font: 'F1', size: 8, color: MUTED_TEXT });
    const rightW = measureTextWidth(rightFooter, 8, false);
    drawText(rightFooter, PAGE_W - MARGIN_X - rightW, 22, { font: 'F1', size: 8, color: MUTED_TEXT });
  });

  // ── ASSEMBLAGE DU FICHIER PDF 1.4 ──────────────────────────────
  // Objets fixes :
  // 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold, 5: F3 Helvetica-Oblique
  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  addObj(''); // 1: placeholder Catalog
  addObj(''); // 2: placeholder Pages
  addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');

  const pageIds = [];
  for (const page of pages) {
    const streamStr = page.ops.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'latin1');
    const contentId = addObj(`<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);

    const annotIds = [];
    for (const link of page.links) {
      const [x1, y1, x2, y2] = link.rect.map(v => v.toFixed(2));
      const safeUri = link.uri.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      const annotId = addObj(
        `<< /Type /Annot /Subtype /Link /Rect [${x1} ${y1} ${x2} ${y2}] /Border [0 0 0] /A << /S /URI /URI (${safeUri}) >> >>`
      );
      annotIds.push(`${annotId} 0 R`);
    }

    const annotsEntry = annotIds.length ? ` /Annots [${annotIds.join(' ')}]` : '';
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentId} 0 R${annotsEntry} >>`
    );
    pageIds.push(`${pageId} 0 R`);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${pageIds.join(' ')}] /Count ${pageIds.length} >>`;

  const chunks = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'];
  const offsets = [0];
  let currentOffset = Buffer.byteLength(chunks[0], 'latin1');

  for (let i = 0; i < objects.length; i++) {
    offsets.push(currentOffset);
    const objStr = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    chunks.push(objStr);
    currentOffset += Buffer.byteLength(objStr, 'latin1');
  }

  const xrefOffset = currentOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n`);
  chunks.push('0000000000 65535 f \n');
  for (let i = 1; i <= objects.length; i++) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.from(chunks.join(''), 'latin1');
}

module.exports = { generateResumePdf };
