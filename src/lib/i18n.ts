import { AppLink, FolderIconKey, VaultFolder, VaultLanguage } from '../types/vault';

export function pickLang(lang: VaultLanguage, ar: string, fr: string, en: string): string {
  if (lang === 'ar') return ar;
  if (lang === 'en' || lang === 'es' || lang === 'de' || lang === 'it' || lang === 'pt' || lang === 'nl' || lang === 'tr') {
    return en;
  }
  return fr;
}

export const FOLDER_ICON_LABELS: Record<
  FolderIconKey,
  { ar: string; fr: string; en: string }
> = {
  folder: { ar: 'عام', fr: 'Général', en: 'General' },
  health: { ar: 'صحة', fr: 'Santé', en: 'Health' },
  caf: { ar: 'عائلة', fr: 'Famille', en: 'Family' },
  mutuelle: { ar: 'تغطية', fr: 'Mutuelle', en: 'Insurance' },
  police: { ar: 'إقامة', fr: 'Séjour', en: 'Residency' },
  bank: { ar: 'بنك', fr: 'Banque', en: 'Bank' },
  car: { ar: 'سيارة', fr: 'Voiture', en: 'Car' },
  travel: { ar: 'سفر', fr: 'Voyage', en: 'Travel' },
  electricity: { ar: 'كهرباء', fr: 'Électricité', en: 'Electricity' },
  internet: { ar: 'إنترنت', fr: 'Internet', en: 'Internet' },
  home: { ar: 'سكن', fr: 'Logement', en: 'Housing' },
  work: { ar: 'عمل', fr: 'Travail', en: 'Work' },
  store: { ar: 'محل/متجر', fr: 'Commerce', en: 'Business' },
  users: { ar: 'العمال', fr: 'Salariés', en: 'Staff' },
  transport: { ar: 'نقل', fr: 'Transport', en: 'Transport' },
  fuel: { ar: 'وقود', fr: 'Carburant', en: 'Fuel' },
  taxes: { ar: 'ضرائب', fr: 'Impôts', en: 'Taxes' },
  city: { ar: 'البلدية', fr: 'Mairie', en: 'City Hall' },
  school: { ar: 'تعليم', fr: 'Études', en: 'Education' },
  justice: { ar: 'عدالة', fr: 'Justice', en: 'Justice' },
  mail: { ar: 'بريد', fr: 'Courrier', en: 'Mail' },
  retirement: { ar: 'تقاعد', fr: 'Retraite', en: 'Retirement' },
};

const DEFAULT_FOLDER_LOCALE: Record<
  string,
  { nameEn: string; descFr: string; descEn: string }
> = {
  'folder-health': {
    nameEn: 'Health · Ameli',
    descFr: 'Carte Vitale, attestations médicales, ordonnances et remboursements Ameli.',
    descEn: 'Health card, medical certificates, prescriptions, and reimbursements.',
  },
  'folder-caf': {
    nameEn: 'CAF · Family Benefits',
    descFr: 'Attestations de paiement, quotient familial et aides au logement (APL).',
    descEn: 'Payment statements, family quotient, and housing benefit records.',
  },
  'folder-mutuelle': {
    nameEn: 'Health Insurance',
    descFr: 'Carte de mutuelle Tiers Payant, contrats et factures de soins.',
    descEn: 'Supplemental health coverage card, policies, and medical bills.',
  },
  'folder-police': {
    nameEn: 'Police · Residency',
    descFr: 'Titre de séjour, récépissé, rendez-vous en préfecture et pièces d’identité.',
    descEn: 'Residence permit, receipts, appointments, and identity documents.',
  },
  'folder-bank': {
    nameEn: 'Bank · IBAN / RIB',
    descFr: 'RIB / IBAN bancaire, relevés mensuels et contrats de compte.',
    descEn: 'Bank account details (IBAN/RIB), monthly statements, and contracts.',
  },
  'folder-car': {
    nameEn: 'Car · Insurance',
    descFr: 'Carte grise, attestation d’assurance, contrôle technique et permis de conduire.',
    descEn: 'Vehicle registration, car insurance, technical inspection, and license.',
  },
  'folder-travel': {
    nameEn: 'Travel · Passport',
    descFr: 'Passeport, visas, billets d’avion ou de train et réservations d’hôtel.',
    descEn: 'Passport, visas, flight or train tickets, and hotel bookings.',
  },
  'folder-electricity': {
    nameEn: 'Electricity · Energy',
    descFr: 'Factures d’électricité et de gaz, justificatif de domicile et contrats.',
    descEn: 'Electricity & gas bills, proof of address, and utility contracts.',
  },
  'folder-internet': {
    nameEn: 'Internet · Mobile',
    descFr: 'Factures fibre et mobile, codes Wi-Fi et contrats d’abonnement.',
    descEn: 'Fiber & mobile bills, Wi-Fi codes, and telecom contracts.',
  },
  'folder-home': {
    nameEn: 'Home · Housing',
    descFr: 'Bail de location ou titre de propriété, justificatifs et assurance habitation.',
    descEn: 'Lease or deed, proof of residence, home insurance, and housing tax.',
  },
  'folder-admin-requests': {
    nameEn: 'Admin Requests',
    descFr: 'Demandes écrites, courriers officiels, réclamations et suivi administratif.',
    descEn: 'Written applications, official letters, claims, and admin tracking.',
  },
  'folder-consumption': {
    nameEn: 'Utility & Household Bills',
    descFr: 'Factures d’eau, de gaz, achats du foyer et dépenses mensuelles.',
    descEn: 'Water and gas bills, household purchases, and monthly expenses.',
  },
  'folder-transport': {
    nameEn: 'Transport Receipts',
    descFr: 'Cartes et abonnements de transport (Navigo, tram, bus) et péages.',
    descEn: 'Transit passes (Navigo, tram, bus) and highway toll receipts.',
  },
  'folder-fuel': {
    nameEn: 'Fuel Receipts',
    descFr: 'Tickets de carburant essence/diesel, cartes carburant et frais de route.',
    descEn: 'Gas & diesel receipts, fuel cards, and travel expense records.',
  },
  'folder-impots': {
    nameEn: 'Taxes · Public Finance',
    descFr: 'Avis d’imposition, numéro fiscal, taxe d’habitation et trésor public.',
    descEn: 'Tax notices, tax ID, property/housing tax, and treasury receipts.',
  },
  'folder-france-travail': {
    nameEn: 'Employment · France Travail',
    descFr: 'Carte de demandeur d’emploi, actualisation, attestations employeur et CPF.',
    descEn: 'Jobseeker card, monthly updates, employer certificates, and training.',
  },
  'folder-retraite': {
    nameEn: 'Retirement · Pension',
    descFr: 'Relevé de carrière, points Agirc-Arrco et attestations de pension.',
    descEn: 'Career statement, pension points, and retirement certificates.',
  },
  'folder-mairie': {
    nameEn: 'City Hall · Civil Status',
    descFr: 'Actes de naissance, livret de famille, mariage et état civil.',
    descEn: 'Birth certificates, family record book, marriage, and civil status acts.',
  },
  'folder-education': {
    nameEn: 'School · University',
    descFr: 'Certificats de scolarité, relevés de notes, inscriptions et bourses Crous.',
    descEn: 'School certificates, transcripts, enrollments, and scholarships.',
  },
  'folder-justice': {
    nameEn: 'Justice · Legal Records',
    descFr: 'Casier judiciaire B3, procès-verbaux, convocations et aide juridictionnelle.',
    descEn: 'Criminal record extract, legal notices, summons, and legal aid.',
  },
  'folder-laposte': {
    nameEn: 'Mail · La Poste / Digiposte',
    descFr: 'Courriers recommandés, récépissés postaux, Digiposte et suivi d’envois.',
    descEn: 'Registered mail, postal receipts, Digiposte, and parcel tracking.',
  },
  'folder-consulat': {
    nameEn: 'Consulate · Embassy',
    descFr: 'Carte consulaire, passeport consulaire, procurations et légalisations.',
    descEn: 'Consular card, consular passport, powers of attorney, and appointments.',
  },
  'folder-assurances': {
    nameEn: 'Insurance Policies',
    descFr: 'Responsabilité civile, assurance scolaire, prévoyance et dossiers sinistres.',
    descEn: 'Liability insurance, school cover, life policy, and claim records.',
  },
  'pro-folder-kbis': {
    nameEn: 'Business Registry · Kbis',
    descFr: 'Extrait Kbis, numéro SIRET, statuts de société et licences d’activité.',
    descEn: 'Kbis extract, SIRET registration, company bylaws, and licenses.',
  },
  'pro-folder-urssaf': {
    nameEn: 'URSSAF · Social Contributions',
    descFr: 'Attestation de vigilance URSSAF, déclarations sociales DSN et cotisations.',
    descEn: 'URSSAF compliance certificate, social filings, and contributions.',
  },
  'pro-folder-taxes': {
    nameEn: 'Business Taxes · VAT',
    descFr: 'Déclarations de TVA, CFE, bilan annuel et avis fiscaux professionnels.',
    descEn: 'VAT filings, business property tax, annual accounts, and tax notices.',
  },
  'pro-folder-employees': {
    nameEn: 'Staff · Contracts · Payroll',
    descFr: 'Contrats de travail, déclarations DPAE, fiches de paie et médecine du travail.',
    descEn: 'Employment contracts, hiring declarations, payslips, and health checks.',
  },
  'pro-folder-suppliers': {
    nameEn: 'Suppliers · Invoices',
    descFr: 'Factures fournisseurs et matières premières, bons de livraison et matériel.',
    descEn: 'Supplier & raw-material invoices, delivery notes, and equipment.',
  },
  'pro-folder-bank': {
    nameEn: 'Business Bank · Accountant',
    descFr: 'RIB professionnel, relevés bancaires, contrats TPE et suivi comptable.',
    descEn: 'Business IBAN, bank statements, POS terminal contracts, and CPA files.',
  },
  'pro-folder-local': {
    nameEn: 'Commercial Lease · Energy',
    descFr: 'Bail commercial 3/6/9, factures d’énergie pro et entretien des équipements.',
    descEn: 'Commercial lease, business utility bills, and equipment maintenance.',
  },
  'pro-folder-hygiene': {
    nameEn: 'Hygiene HACCP · Pro Insurance',
    descFr: 'Attestations HACCP, relevés de température, assurance local et extincteurs.',
    descEn: 'HACCP hygiene certs, temperature logs, premises insurance, and safety.',
  },
  'pro-folder-chambre': {
    nameEn: 'Chamber of Commerce & Crafts',
    descFr: 'Carte d’artisan, extrait d’immatriculation CMA / CCI et formations.',
    descEn: 'Artisan card, Chamber of Crafts/Commerce registration, and training.',
  },
  'pro-folder-travail': {
    nameEn: 'Labor Inspection & Health',
    descFr: 'Registre unique du personnel, fiches d’aptitude, DUERP et contrôles.',
    descEn: 'Staff register, medical fitness certs, risk assessment, and audits.',
  },
  'pro-folder-mairie-pro': {
    nameEn: 'City Permits · ERP',
    descFr: 'Autorisation d’ouverture ERP, terrasse, devanture et commissions de sécurité.',
    descEn: 'Public premises permit, storefront/terrace permits, and safety checks.',
  },
};

const DEFAULT_LINK_LOCALE: Record<
  string,
  { en: string; noteFr?: string; noteEn?: string }
> = {
  'link-ameli': {
    en: 'Ameli Health Account',
    noteFr: 'Attestation de droits et remboursements',
    noteEn: 'Entitlement certificate & reimbursements',
  },
  'link-monespacesante': {
    en: 'Mon Espace Santé',
    noteFr: 'Résultats d’analyses et ordonnances',
    noteEn: 'Lab results & prescriptions',
  },
  'link-caf-portal': {
    en: 'CAF My Account',
    noteFr: 'Attestation de droits et paiements',
    noteEn: 'Download benefit & payment statements',
  },
  'link-anef': {
    en: 'ANEF Residency Portal',
    noteFr: 'Suivi du titre de séjour et renouvellement',
    noteEn: 'Track residence permit & renewal',
  },
  'link-service-public': { en: 'Service-Public.fr' },
  'link-ants-car': { en: 'ANTS Vehicle Registration' },
  'link-ants-permis': { en: 'ANTS Driving License' },
  'link-passeport': { en: 'ANTS Passport' },
  'link-sncf': { en: 'SNCF Connect' },
  'link-admin-service-public': { en: 'Service-Public · Online Forms' },
  'link-idfm': { en: 'Île-de-France Mobilités' },
  'link-impots-gouv': {
    en: 'Impôts.gouv.fr (Taxes)',
    noteFr: 'Déclaration annuelle et avis d’imposition',
    noteEn: 'Annual tax filing & tax notices',
  },
  'link-payfip': { en: 'PayFiP · Public Payments' },
  'link-france-travail': { en: 'France Travail (Employment)' },
  'link-cpf': { en: 'My Training Account (CPF)' },
  'link-lassurance-retraite': { en: 'Retirement Insurance' },
  'link-info-retraite': { en: 'Info-Retraite.fr' },
  'link-etat-civil': { en: 'Civil Status Certificates' },
  'link-france-identite': { en: 'France Identité' },
  'link-crous': { en: 'Student Services · Crous' },
  'link-education-gouv': { en: 'Education.gouv.fr' },
  'link-casier-judiciaire': { en: 'National Criminal Record' },
  'link-justice-fr': { en: 'Justice.fr' },
  'link-laposte': { en: 'La Poste' },
  'link-digiposte': { en: 'Digiposte' },
  'link-diplomatie': { en: 'France Diplomacy' },
  'pro-link-inpi': { en: 'INPI Business Portal' },
  'pro-link-infogreffe': { en: 'Infogreffe · Kbis' },
  'pro-link-urssaf': { en: 'My URSSAF Account' },
  'pro-link-net-entreprises': { en: 'Net-Entreprises.fr' },
  'pro-link-impots-pro': { en: 'Business Tax Portal' },
  'pro-link-dpae': { en: 'DPAE Hiring Declaration' },
  'pro-link-cma': { en: 'Chamber of Crafts (CMA)' },
  'pro-link-cci': { en: 'CCI France' },
  'pro-link-travail-gouv': { en: 'Ministry of Labor' },
  'pro-link-entreprendre': { en: 'Entreprendre Service-Public' },
};

function hasArabicScript(value?: string): boolean {
  return Boolean(value && /[\u0600-\u06FF]/.test(value));
}

export function getLocalizedFolderName(folder: VaultFolder, lang: VaultLanguage): string {
  if (lang === 'ar') return folder.nameAr || folder.nameFr;
  if (lang === 'en') {
    const mapped = DEFAULT_FOLDER_LOCALE[folder.id]?.nameEn;
    if (mapped) return mapped;
    return !hasArabicScript(folder.nameFr) ? folder.nameFr : folder.nameAr;
  }
  return folder.nameFr || folder.nameAr;
}

export function getLocalizedFolderDesc(folder: VaultFolder, lang: VaultLanguage): string {
  if (lang === 'ar') return folder.description;
  const mapped = DEFAULT_FOLDER_LOCALE[folder.id];
  if (mapped) {
    return lang === 'en' ? mapped.descEn : mapped.descFr;
  }
  return hasArabicScript(folder.description) ? '' : folder.description;
}

export function getLocalizedLinkLabel(link: AppLink, lang: VaultLanguage): string {
  if (lang === 'ar') return link.labelAr || link.labelFr;
  if (lang === 'en') {
    const mapped = DEFAULT_LINK_LOCALE[link.id]?.en;
    if (mapped) return mapped;
    return !hasArabicScript(link.labelFr) ? link.labelFr : link.labelAr;
  }
  return link.labelFr || link.labelAr;
}

export function getLocalizedLinkNote(link: AppLink, lang: VaultLanguage): string | undefined {
  if (!link.note) return undefined;
  if (lang === 'ar') return link.note;
  const mapped = DEFAULT_LINK_LOCALE[link.id];
  if (mapped) {
    return lang === 'en' ? mapped.noteEn || link.note : mapped.noteFr || link.note;
  }
  return hasArabicScript(link.note) ? undefined : link.note;
}
