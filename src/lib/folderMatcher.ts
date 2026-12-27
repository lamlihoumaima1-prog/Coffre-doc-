import { VaultFolder } from '../types/vault';

const FOLDER_KEYWORD_RULES: Array<{ folderId: string; keywords: string[] }> = [
  {
    folderId: 'folder-health',
    keywords: ['ameli', 'cpam', 'vitale', 'sante', 'santé', 'ordonnance', 'medical', 'médical', 'doctolib', 'الصحة', 'أميلي'],
  },
  {
    folderId: 'folder-caf',
    keywords: ['caf', 'allocataire', 'quotient', 'apl', 'prime d\'activite', 'لاكاف'],
  },
  {
    folderId: 'folder-mutuelle',
    keywords: ['mutuelle', 'aesio', 'aésio', 'alan', 'harmonie', 'mma', 'tiers payant', 'لاميتيل'],
  },
  {
    folderId: 'folder-impots',
    keywords: ['impot', 'impôts', 'dgfip', 'avis d\'imposition', 'taxe', 'finances publiques', 'payfip', 'الضرائب'],
  },
  {
    folderId: 'folder-france-travail',
    keywords: ['france travail', 'pole emploi', 'pôle emploi', 'chomage', 'chômage', 'cpf', 'attestation employeur', 'البطالة'],
  },
  {
    folderId: 'folder-retraite',
    keywords: ['retraite', 'cnav', 'carsat', 'agirc', 'arrco', 'carriere', 'carrière', 'التقاعد'],
  },
  {
    folderId: 'folder-mairie',
    keywords: ['mairie', 'etat civil', 'état civil', 'acte de naissance', 'livret de famille', 'البلدية'],
  },
  {
    folderId: 'folder-education',
    keywords: ['crous', 'ecole', 'école', 'universite', 'université', 'scolarite', 'scolarité', 'parcoursup', 'etudiant', 'المدرسة', 'الجامعة'],
  },
  {
    folderId: 'folder-justice',
    keywords: ['justice', 'casier', 'tribunal', 'huissier', 'avocat', 'العدالة'],
  },
  {
    folderId: 'folder-laposte',
    keywords: ['laposte', 'la poste', 'digiposte', 'recommande', 'recommandé', 'colissimo', 'البريد'],
  },
  {
    folderId: 'folder-consulat',
    keywords: ['consulat', 'ambassade', 'diplomatie', 'القنصلية'],
  },
  {
    folderId: 'folder-police',
    keywords: ['prefecture', 'préfecture', 'anef', 'titre de sejour', 'titre de séjour', 'recepisse', 'récépissé', 'police', 'الشرطة', 'الإقامة'],
  },
  {
    folderId: 'folder-bank',
    keywords: ['rib', 'iban', 'banque', 'bnp', 'credit agricole', 'crédit agricole', 'societe generale', 'lcl', 'bourso', 'revolut', 'releve', 'relevé', 'البنك'],
  },
  {
    folderId: 'folder-car',
    keywords: ['carte grise', 'ants', 'permis', 'controle technique', 'contrôle technique', 'immatriculation', 'السيارة'],
  },
  {
    folderId: 'folder-travel',
    keywords: ['passeport', 'visa', 'billet', 'sncf', 'avion', 'vol', 'hotel', 'hôtel', 'السفر'],
  },
  {
    folderId: 'folder-electricity',
    keywords: ['edf', 'engie', 'totalenergies', 'electricite', 'électricité', 'compteur', 'الكهرباء'],
  },
  {
    folderId: 'folder-internet',
    keywords: ['orange', 'sosh', 'free', 'sfr', 'bouygues', 'fibre', 'mobile', 'box', 'الإنترنت'],
  },
  {
    folderId: 'folder-home',
    keywords: ['loyer', 'quittance', 'bail', 'logement', 'habitation', 'domicile', 'المنزل'],
  },
  {
    folderId: 'folder-transport',
    keywords: ['navigo', 'idfm', 'ratp', 'metro', 'métro', 'transport', 'peage', 'péage', 'النقل'],
  },
  {
    folderId: 'folder-fuel',
    keywords: ['carburant', 'essence', 'diesel', 'gazole', 'station', 'الوقود'],
  },
  {
    folderId: 'pro-folder-urssaf',
    keywords: ['urssaf', 'dsn', 'net-entreprises', 'أورساف'],
  },
  {
    folderId: 'pro-folder-kbis',
    keywords: ['kbis', 'siret', 'siren', 'inpi', 'infogreffe', 'السجل التجاري'],
  },
  {
    folderId: 'pro-folder-taxes',
    keywords: ['tva', 'cfe', 'cfspro', 'bilan'],
  },
  {
    folderId: 'pro-folder-employees',
    keywords: ['dpae', 'fiche de paie', 'bulletin de paie', 'salarie', 'salarié'],
  },
];

export function suggestFolderIdFromMetadata(
  folders: VaultFolder[],
  text: string,
  fallbackFolderId: string
): string {
  const haystack = text.toLowerCase();
  if (!haystack.trim()) return fallbackFolderId;

  const availableIds = new Set(folders.map((f) => f.id));
  for (const rule of FOLDER_KEYWORD_RULES) {
    if (!availableIds.has(rule.folderId)) continue;
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.folderId;
    }
  }
  return fallbackFolderId;
}
