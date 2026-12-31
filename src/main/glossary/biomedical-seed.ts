import type { BuiltInOntologyStats, GlossaryCategory } from '../../shared/types';

export interface BiomedicalSeedSense {
  term: string;
  expansion: string;
  therapeuticArea: string;
  category: GlossaryCategory;
  contextKeywords: string[];
  spokenAliases: string[];
  priority?: number;
}

export const THERAPEUTIC_AREA_PRESETS: string[] = [
  'Endocrinology & Cardiometabolic',
  'Spine & Orthopedics',
  'Oncology & Hematology',
  'Cardiology & Vascular',
  'Neurology & Psychiatry',
  'Immunology & Dermatology',
  'Respiratory & Pulmonology',
  'Gastroenterology',
  'Ophthalmology',
  'Nephrology & Rare Disease',
  'Infectious Disease',
  'Medical Affairs & HEOR'
];

export const THERAPEUTIC_AREA_KEYWORDS: Record<string, string[]> = {
  'Endocrinology & Cardiometabolic': [
    'endocrin', 'diabet', 't2dm', 't1dm', 'obes', 'cardiometabolic', 'metabolic',
    'glp-1', 'glp1', 'sglt2', 'hba1c', 'a1c', 'glycem', 'insulin', 'incretin',
    'mash', 'nash', 'masld', 'lipid', 'dyslipid', 'cholesterol', 'pcsk9', 'gip', 'ckd'
  ],
  'Spine & Orthopedics': [
    'spine', 'spinal', 'orthop', 'lumbar', 'cervical', 'thoracic', 'tlif', 'plif',
    'alif', 'llif', 'xlif', 'acdf', 'fusion', 'interbody', 'pedicle', 'spondyl',
    'disc', 'degenerative', 'arthroplast', 'knee', 'hip', 'osteopor', 'sciatica'
  ],
  'Oncology & Hematology': [
    'oncol', 'hematol', 'cancer', 'carcinoma', 'tumor', 'tumour', 'nsclc', 'sclc',
    'lung', 'breast', 'tnbc', 'melanoma', 'leukemia', 'lymphoma', 'myeloma', 'aml',
    'cll', 'dlbcl', 'egfr', 'her2', 'kras', 'pd-1', 'pd-l1', 'ctdna', 'chemo',
    'immunotherapy', 'progression-free', 'overall survival', 'metastat', 'adc', 'car-t'
  ],
  'Cardiology & Vascular': [
    'cardio', 'cardiac', 'heart failure', 'hfref', 'hfpef', 'afib', 'atrial fibrill',
    'coronary', 'myocardial', 'stemi', 'nstemi', 'tavr', 'aortic', 'mitral', 'valve',
    'arrhythm', 'hypertens', 'pulmonary arterial', 'pah', 'amyloid', 'thromb', 'dvt'
  ],
  'Neurology & Psychiatry': [
    'neurol', 'psychiatr', 'alzheimer', 'amyloid', 'tau', 'aria', 'dementia',
    'multiple sclerosis', 'rrms', 'spms', 'ppms', 'parkinson', 'epilep', 'seizure',
    'migraine', 'cgrp', 'als', 'gmg', 'myasthenia', 'cidp', 'neuropath', 'depress', 'mdd'
  ],
  'Immunology & Dermatology': [
    'immunol', 'dermatol', 'rheumat', 'atopic dermatitis', 'eczema', 'psoria',
    'pso', 'psa', 'hidradenitis', 'urticaria', 'alopecia', 'vitiligo', 'lupus',
    'sle', 'rheumatoid', 'ankylosing', 'spondylitis', 'il-4', 'il-13', 'il-17',
    'il-23', 'jak', 'tyk2', 'biologic', 'prefilled syringe'
  ],
  'Respiratory & Pulmonology': [
    'respirat', 'pulmon', 'asthma', 'copd', 'fev1', 'feno', 'ipf', 'ild',
    'fibrosis', 'bronch', 'eosinophil', 'inhaler', 'tslp', 'cystic fibrosis'
  ],
  'Gastroenterology': [
    'gastro', 'ibd', 'crohn', 'ulcerative colitis', 'eoe', 'esophag', 'celiac',
    'hepat', 'liver', 'cirrhosis', 'bile', 'endoscop', 'fecal calprotectin'
  ],
  'Ophthalmology': [
    'ophthal', 'retin', 'macular', 'amd', 'namd', 'geographic atrophy', 'dme',
    'uveitis', 'glaucoma', 'vitre', 'intravitreal', 'vegf', 'bcva', 'etdrs', 'oct'
  ],
  'Nephrology & Rare Disease': [
    'nephrol', 'renal', 'kidney', 'igan', 'fsgs', 'adpkd', 'proteinuria', 'egfr',
    'uacr', 'dialysis', 'rare disease', 'ahus', 'pnh', 'hae', 'duchenne', 'gene therapy'
  ],
  'Infectious Disease': [
    'infect', 'viral', 'hiv', 'hbv', 'hcv', 'rsv', 'covid', 'influenza',
    'antimicrobial', 'antibiotic', 'fungal', 'vaccine', 'prep'
  ],
  'Medical Affairs & HEOR': [
    'advisory board', 'adboard', 'heor', 'real-world', 'rwe', 'rwd', 'payer',
    'market access', 'formulary', 'rems', 'qaly', 'value dossier', 'medical affairs'
  ]
};

export const BIOMEDICAL_SEED_TERMS: BiomedicalSeedSense[] = [
  // ================= Endocrinology & Cardiometabolic =================
  {
    term: 'GLP-1',
    expansion: 'Glucagon-Like Peptide-1 (Receptor Agonist class / incretin)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'class',
    contextKeywords: ['incretin', 'diabetes', 'obesity', 'semaglutide', 'liraglutide', 'weight'],
    spokenAliases: ['GLP1', 'GLP 1', 'G L P 1'],
    priority: 100
  },
  {
    term: 'GLP-1 RA',
    expansion: 'Glucagon-Like Peptide-1 Receptor Agonist',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'class',
    contextKeywords: ['incretin', 'diabetes', 'obesity', 'a1c', 'weight loss'],
    spokenAliases: ['GLP1 RA', 'GLP 1 RA', 'GLP-1 receptor agonist'],
    priority: 95
  },
  {
    term: 'SGLT2 inhibitors',
    expansion: 'Sodium-Glucose Cotransporter-2 Inhibitors',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'class',
    contextKeywords: ['diabetes', 'heart failure', 'ckd', 'empagliflozin', 'dapagliflozin', 'renal'],
    spokenAliases: ['SGLT2-inhibitors', 'SGLT-2 inhibitors', 'SGLT 2 inhibitors', 'SGLT2i', 'SGLT two inhibitors'],
    priority: 100
  },
  {
    term: 'SGLT2',
    expansion: 'Sodium-Glucose Cotransporter-2',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'acronym',
    contextKeywords: ['diabetes', 'heart failure', 'ckd', 'renal', 'glycosuria'],
    spokenAliases: ['SGLT 2', 'SGLT-2', 'SGLT two', 'S G L T 2'],
    priority: 95
  },
  {
    term: 'HbA1c',
    expansion: 'Hemoglobin A1c (Glycated Hemoglobin)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'biomarker',
    contextKeywords: ['glycemic', 'glucose', 'diabetes', 't2dm', 'insulin', 'endocrinology'],
    spokenAliases: ['HBA1c', 'HbA1C', 'HB A1C', 'HBA 1C', 'A1c', 'hemoglobin A1c'],
    priority: 100
  },
  {
    term: 'GIP/GLP-1',
    expansion: 'Glucose-Dependent Insulinotropic Polypeptide / GLP-1 Dual Agonist',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'class',
    contextKeywords: ['tirzepatide', 'surpass', 'surmount', 'incretin', 'twincretin'],
    spokenAliases: ['GIP GLP 1', 'GIP GLP-1', 'twincretin'],
    priority: 90
  },
  {
    term: 'DPP-4',
    expansion: 'Dipeptidyl Peptidase-4 (Inhibitor)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'class',
    contextKeywords: ['sitagliptin', 'linagliptin', 'diabetes', 'incretin'],
    spokenAliases: ['DPP4', 'DPP 4'],
    priority: 75
  },
  {
    term: 'T2DM',
    expansion: 'Type 2 Diabetes Mellitus',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'disease',
    contextKeywords: ['diabetes', 'hba1c', 'insulin', 'glycemic', 'metformin'],
    spokenAliases: ['T2D', 'type 2 diabetes'],
    priority: 92
  },
  {
    term: 'T1DM',
    expansion: 'Type 1 Diabetes Mellitus',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'disease',
    contextKeywords: ['autoimmune diabetes', 'insulin', 'cgm', 'dka', 'beta cell'],
    spokenAliases: ['T1D', 'type 1 diabetes'],
    priority: 80
  },
  {
    term: 'MASH',
    expansion: 'Metabolic Dysfunction-Associated Steatohepatitis (formerly NASH)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'disease',
    contextKeywords: ['liver', 'fibrosis', 'steatosis', 'masld', 'nash', 'resmetirom'],
    spokenAliases: ['NASH', 'MASLD/MASH'],
    priority: 88
  },
  {
    term: 'MASLD',
    expansion: 'Metabolic Dysfunction-Associated Steatotic Liver Disease (formerly NAFLD)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'disease',
    contextKeywords: ['fatty liver', 'nafld', 'mash', 'steatosis'],
    spokenAliases: ['NAFLD'],
    priority: 82
  },
  {
    term: 'MACE',
    expansion: 'Major Adverse Cardiovascular Events',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'endpoint',
    contextKeywords: ['3-point mace', 'cvot', 'cardiovascular', 'mi', 'stroke', 'cv death'],
    spokenAliases: ['3-point MACE', '4-point MACE'],
    priority: 90
  },
  {
    term: 'CGM',
    expansion: 'Continuous Glucose Monitoring',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'procedure',
    contextKeywords: ['time in range', 'sensor', 'glucose', 'dexcom', 'freestyle', 'insulin'],
    spokenAliases: ['continuous glucose monitor'],
    priority: 82
  },
  {
    term: 'TIR',
    expansion: 'Time in Range (Glucose 70-180 mg/dL)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'endpoint',
    contextKeywords: ['cgm', 'glucose', 'glycemic', 't1dm', 't2dm'],
    spokenAliases: ['time in range'],
    priority: 75
  },
  {
    term: 'DKA',
    expansion: 'Diabetic Ketoacidosis',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'disease',
    contextKeywords: ['ketones', 'sglt2', 'insulin', 'euglycemic', 'acidosis'],
    spokenAliases: ['ketoacidosis'],
    priority: 80
  },
  {
    term: 'PCSK9',
    expansion: 'Proprotein Convertase Subtilisin/Kexin Type 9',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'biomarker',
    contextKeywords: ['ldl', 'lipid', 'statin', 'evolocumab', 'alirocumab', 'inclisiran'],
    spokenAliases: ['PCSK 9', 'P C S K 9'],
    priority: 84
  },
  {
    term: 'LDL-C',
    expansion: 'Low-Density Lipoprotein Cholesterol',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'biomarker',
    contextKeywords: ['lipid', 'statin', 'pcsk9', 'atherosclerosis', 'cvd'],
    spokenAliases: ['LDLC', 'LDL cholesterol'],
    priority: 85
  },
  {
    term: 'Lp(a)',
    expansion: 'Lipoprotein(a)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'biomarker',
    contextKeywords: ['lipoprotein', 'cardiovascular', 'lipid', 'pelacarsen', 'olpasiran'],
    spokenAliases: ['LP little a', 'L P A', 'lipoprotein little a'],
    priority: 84
  },
  {
    term: 'CVOT',
    expansion: 'Cardiovascular Outcomes Trial',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'endpoint',
    contextKeywords: ['mace', 'fda', 'diabetes', 'obesity', 'outcomes'],
    spokenAliases: ['CV outcomes trial'],
    priority: 76
  },
  {
    term: 'semaglutide',
    expansion: 'GLP-1 Receptor Agonist (Ozempic / Wegovy / Rybelsus)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['glp-1', 'ozempic', 'wegovy', 'select', 'sustain', 'obesity', 'diabetes'],
    spokenAliases: ['sema'],
    priority: 88
  },
  {
    term: 'tirzepatide',
    expansion: 'Dual GIP/GLP-1 Receptor Agonist (Mounjaro / Zepbound)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['gip', 'glp-1', 'mounjaro', 'zepbound', 'surpass', 'surmount'],
    spokenAliases: ['tirzepatide'],
    priority: 88
  },
  {
    term: 'empagliflozin',
    expansion: 'SGLT2 Inhibitor (Jardiance)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['sglt2', 'jardiance', 'emperor', 'empa-kidney'],
    spokenAliases: ['empa'],
    priority: 82
  },
  {
    term: 'dapagliflozin',
    expansion: 'SGLT2 Inhibitor (Farxiga)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['sglt2', 'farxiga', 'dapa-hf', 'dapa-ckd'],
    spokenAliases: ['dapa'],
    priority: 82
  },
  {
    term: 'finerenone',
    expansion: 'Non-steroidal Mineralocorticoid Receptor Antagonist (Kerendia)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['nsmra', 'mra', 'ckd', 'diabetes', 'fidelio', 'figaro', 'finearts'],
    spokenAliases: ['kerendia'],
    priority: 80
  },
  {
    term: 'resmetirom',
    expansion: 'THR-beta Agonist for MASH (Rezdiffra)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['mash', 'nash', 'fibrosis', 'rezdiffra', 'maestro'],
    spokenAliases: ['rezdiffra'],
    priority: 78
  },
  {
    term: 'inclisiran',
    expansion: 'siRNA Targeting PCSK9 (Leqvio)',
    therapeuticArea: 'Endocrinology & Cardiometabolic',
    category: 'drug',
    contextKeywords: ['pcsk9', 'ldl', 'sirna', 'leqvio', 'orion'],
    spokenAliases: ['leqvio'],
    priority: 75
  },

  // ================= Spine & Orthopedics =================
  {
    term: 'TLIF',
    expansion: 'Transforaminal Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['lumbar', 'spine', 'fusion', 'interbody', 'spondylolisthesis', 'cage', 'pedicle', 'l4', 'l5', 's1'],
    spokenAliases: ['T-lift', 'tea lift', 'T lift', 'tee lift'],
    priority: 100
  },
  {
    term: 'MIS-TLIF',
    expansion: 'Minimally Invasive Transforaminal Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['minimally invasive', 'lumbar', 'spine', 'tlif', 'tubular'],
    spokenAliases: ['MIS T-lift', 'MIS TLIF'],
    priority: 92
  },
  {
    term: 'PLIF',
    expansion: 'Posterior Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['posterior', 'lumbar', 'spine', 'interbody', 'fusion'],
    spokenAliases: ['P-lift', 'pea lift', 'P lift'],
    priority: 90
  },
  {
    term: 'ALIF',
    expansion: 'Anterior Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['anterior', 'lumbar', 'spine', 'retroperitoneal', 'lordosis'],
    spokenAliases: ['A-lift', 'A lift'],
    priority: 90
  },
  {
    term: 'LLIF',
    expansion: 'Lateral Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['lateral', 'transpsoas', 'lumbar', 'spine', 'xlif'],
    spokenAliases: ['L-lift', 'L lift'],
    priority: 86
  },
  {
    term: 'XLIF',
    expansion: 'Extreme Lateral Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['lateral', 'lumbar', 'spine', 'nuvasive'],
    spokenAliases: ['X-lift', 'ex lift', 'X lift'],
    priority: 84
  },
  {
    term: 'OLIF',
    expansion: 'Oblique Lumbar Interbody Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['oblique', 'lumbar', 'spine', 'interbody'],
    spokenAliases: ['O-lift', 'O lift'],
    priority: 82
  },
  {
    term: 'ACDF',
    expansion: 'Anterior Cervical Discectomy and Fusion',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['cervical', 'neck', 'myelopathy', 'radiculopathy', 'c5', 'c6', 'discectomy'],
    spokenAliases: ['A C D F'],
    priority: 92
  },
  {
    term: 'ODI',
    expansion: 'Oswestry Disability Index',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'endpoint',
    contextKeywords: ['low back pain', 'lumbar', 'spine', 'disability', 'pro'],
    spokenAliases: ['Oswestry score', 'O D I'],
    priority: 86
  },
  {
    term: 'VAS',
    expansion: 'Visual Analog Scale (Pain Assessment)',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'endpoint',
    contextKeywords: ['pain', 'back pain', 'leg pain', 'score', 'mm'],
    spokenAliases: ['V A S score'],
    priority: 80
  },
  {
    term: 'BMP-2',
    expansion: 'Bone Morphogenetic Protein-2 (rhBMP-2 / Infuse)',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'drug',
    contextKeywords: ['bone graft', 'fusion', 'arthrodesis', 'spine', 'osteogenic'],
    spokenAliases: ['BMP2', 'BMP 2', 'rhBMP-2'],
    priority: 84
  },
  {
    term: 'PEEK',
    expansion: 'Polyetheretherketone (Interbody Cage Biomaterial)',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['cage', 'titanium', 'implant', 'interbody', 'subsidence'],
    spokenAliases: ['peek cage'],
    priority: 82
  },
  {
    term: 'DDD',
    expansion: 'Degenerative Disc Disease',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'disease',
    contextKeywords: ['disc', 'lumbar', 'cervical', 'spine', 'back pain'],
    spokenAliases: ['D D D'],
    priority: 82
  },
  {
    term: 'LSS',
    expansion: 'Lumbar Spinal Stenosis',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'disease',
    contextKeywords: ['claudication', 'lumbar', 'decompression', 'laminectomy'],
    spokenAliases: ['lumbar stenosis'],
    priority: 80
  },
  {
    term: 'TKA',
    expansion: 'Total Knee Arthroplasty',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['knee', 'osteoarthritis', 'joint replacement', 'orthopedic'],
    spokenAliases: ['total knee'],
    priority: 78
  },
  {
    term: 'THA',
    expansion: 'Total Hip Arthroplasty',
    therapeuticArea: 'Spine & Orthopedics',
    category: 'procedure',
    contextKeywords: ['hip', 'osteoarthritis', 'joint replacement', 'acetabular'],
    spokenAliases: ['total hip'],
    priority: 78
  },

  // ================= Oncology & Hematology =================
  {
    term: 'NSCLC',
    expansion: 'Non-Small Cell Lung Cancer',
    therapeuticArea: 'Oncology & Hematology',
    category: 'disease',
    contextKeywords: ['lung', 'egfr', 'alk', 'kras', 'squamous', 'adenocarcinoma', 'pdl1'],
    spokenAliases: ['N S C L C'],
    priority: 98
  },
  {
    term: 'SCLC',
    expansion: 'Small Cell Lung Cancer',
    therapeuticArea: 'Oncology & Hematology',
    category: 'disease',
    contextKeywords: ['extensive-stage', 'limited-stage', 'lung', 'dll3', 'tarlatamab'],
    spokenAliases: ['S C L C'],
    priority: 88
  },
  {
    term: 'TNBC',
    expansion: 'Triple-Negative Breast Cancer',
    therapeuticArea: 'Oncology & Hematology',
    category: 'disease',
    contextKeywords: ['breast', 'brca', 'trop-2', 'sacituzumab', 'pembrolizumab'],
    spokenAliases: ['T N B C'],
    priority: 86
  },
  {
    term: 'EGFR',
    expansion: 'Epidermal Growth Factor Receptor',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['exon 19', 'l858r', 'exon 20', 't790m', 'osimertinib', 'nsclc', 'amivantamab'],
    spokenAliases: ['E G F R'],
    priority: 96
  },
  {
    term: 'HER2',
    expansion: 'Human Epidermal Growth Factor Receptor 2 (ERBB2)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['her2-low', 'breast', 'gastric', 't-dxd', 'trastuzumab', 'ihc'],
    spokenAliases: ['HER-2', 'her two', 'HER2-low'],
    priority: 95
  },
  {
    term: 'KRAS',
    expansion: 'Kirsten Rat Sarcoma Viral Oncogene Homolog (e.g., KRAS G12C)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['g12c', 'g12d', 'sotorasib', 'adagrasib', 'nsclc', 'colorectal'],
    spokenAliases: ['K-RAS', 'kay rass'],
    priority: 90
  },
  {
    term: 'PD-1',
    expansion: 'Programmed Cell Death Protein 1',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['checkpoint', 'pembrolizumab', 'nivolumab', 'immunotherapy'],
    spokenAliases: ['PD1', 'PD 1'],
    priority: 90
  },
  {
    term: 'PD-L1',
    expansion: 'Programmed Death-Ligand 1',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['tps', 'cps', 'expression', 'atezolizumab', 'durvalumab', 'checkpoint'],
    spokenAliases: ['PDL1', 'PD L1'],
    priority: 92
  },
  {
    term: 'ADC',
    expansion: 'Antibody-Drug Conjugate',
    therapeuticArea: 'Oncology & Hematology',
    category: 'class',
    contextKeywords: ['payload', 'linker', 't-dxd', 'sacituzumab', 'datopotamab', 'enfortumab', 'ild'],
    spokenAliases: ['A D C', 'antibody drug conjugate'],
    priority: 95
  },
  {
    term: 'CAR-T',
    expansion: 'Chimeric Antigen Receptor T-Cell Therapy',
    therapeuticArea: 'Oncology & Hematology',
    category: 'class',
    contextKeywords: ['crs', 'icans', 'bcma', 'cd19', 'lymphodepletion', 'infusion', 'myeloma'],
    spokenAliases: ['CAR T', 'cart therapy'],
    priority: 92
  },
  {
    term: 'BiTE',
    expansion: 'Bispecific T-Cell Engager',
    therapeuticArea: 'Oncology & Hematology',
    category: 'class',
    contextKeywords: ['bispecific', 'cd3', 'crs', 'step-up dosing', 'myeloma', 'sclc'],
    spokenAliases: ['bispecific'],
    priority: 85
  },
  {
    term: 'TKI',
    expansion: 'Tyrosine Kinase Inhibitor',
    therapeuticArea: 'Oncology & Hematology',
    category: 'class',
    contextKeywords: ['kinase', 'egfr', 'alk', 'osimertinib', 'alectinib', 'lorlatinib'],
    spokenAliases: ['T K I'],
    priority: 90
  },
  {
    term: 'ctDNA',
    expansion: 'Circulating Tumor DNA (Liquid Biopsy)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'biomarker',
    contextKeywords: ['liquid biopsy', 'mrd', 'clearance', 'ngs', 'shedding'],
    spokenAliases: ['c t DNA', 'CT DNA', 'C T D N A'],
    priority: 92
  },
  {
    term: 'MRD',
    expansion: 'Minimal Residual Disease / Measurable Residual Disease',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['negativity', 'myeloma', 'leukemia', 'ctdna', 'flow cytometry'],
    spokenAliases: ['M R D'],
    priority: 90
  },
  {
    term: 'NGS',
    expansion: 'Next-Generation Sequencing',
    therapeuticArea: 'Oncology & Hematology',
    category: 'procedure',
    contextKeywords: ['genomic', 'panel', 'tissue', 'biopsy', 'mutation', 'rna'],
    spokenAliases: ['N G S'],
    priority: 88
  },
  // COLLIDING ACRONYM: PFS in Oncology
  {
    term: 'PFS',
    expansion: 'Progression-Free Survival',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['kaplan', 'hazard ratio', 'median', 'bicr', 'recist', 'tumor', 'cancer', 'survival', 'os'],
    spokenAliases: ['P F S', 'mPFS'],
    priority: 98
  },
  // COLLIDING ACRONYM: OS in Oncology
  {
    term: 'OS',
    expansion: 'Overall Survival',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['kaplan', 'hazard ratio', 'mortality', 'median', 'cancer', 'tumor', 'pfs', 'survival'],
    spokenAliases: ['O S', 'mOS'],
    priority: 98
  },
  {
    term: 'ORR',
    expansion: 'Objective Response Rate',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['complete response', 'partial response', 'recist', 'tumor', 'response'],
    spokenAliases: ['O R R'],
    priority: 92
  },
  {
    term: 'DOR',
    expansion: 'Duration of Response',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['responder', 'orr', 'recist', 'months'],
    spokenAliases: ['D O R'],
    priority: 85
  },
  {
    term: 'pCR',
    expansion: 'Pathologic Complete Response',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['neoadjuvant', 'resection', 'breast', 'lung', 'pathology'],
    spokenAliases: ['path CR', 'P C R'],
    priority: 85
  },
  {
    term: 'DFS',
    expansion: 'Disease-Free Survival',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['adjuvant', 'recurrence', 'resection', 'early stage'],
    spokenAliases: ['D F S'],
    priority: 84
  },
  {
    term: 'EFS',
    expansion: 'Event-Free Survival',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['neoadjuvant', 'perioperative', 'recurrence'],
    spokenAliases: ['E F S'],
    priority: 84
  },
  {
    term: 'RECIST',
    expansion: 'Response Evaluation Criteria in Solid Tumors (v1.1)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['target lesion', 'imaging', 'ct scan', 'partial response'],
    spokenAliases: ['RECIST 1.1'],
    priority: 85
  },
  {
    term: 'ECOG',
    expansion: 'Eastern Cooperative Oncology Group Performance Status',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['performance status', 'ps 0', 'ps 1', 'ps 2', 'fitness'],
    spokenAliases: ['E-cog', 'ECOG PS'],
    priority: 84
  },
  {
    term: 'irAE',
    expansion: 'Immune-Related Adverse Event',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['pneumonitis', 'colitis', 'hepatitis', 'thyroiditis', 'steroids', 'checkpoint'],
    spokenAliases: ['I R A E'],
    priority: 86
  },
  {
    term: 'TRAE',
    expansion: 'Treatment-Related Adverse Event',
    therapeuticArea: 'Oncology & Hematology',
    category: 'endpoint',
    contextKeywords: ['grade 3', 'grade 4', 'toxicity', 'discontinuation', 'safety'],
    spokenAliases: ['T R A E', 'TEAE'],
    priority: 84
  },
  {
    term: 'CRS',
    expansion: 'Cytokine Release Syndrome',
    therapeuticArea: 'Oncology & Hematology',
    category: 'disease',
    contextKeywords: ['tocilizumab', 'car-t', 'bispecific', 'fever', 'cytokine'],
    spokenAliases: ['C R S'],
    priority: 86
  },
  {
    term: 'ICANS',
    expansion: 'Immune Effector Cell-Associated Neurotoxicity Syndrome',
    therapeuticArea: 'Oncology & Hematology',
    category: 'disease',
    contextKeywords: ['neurotoxicity', 'car-t', 'crs', 'encephalopathy'],
    spokenAliases: ['eye cans'],
    priority: 82
  },
  {
    term: 'osimertinib',
    expansion: 'Third-Generation EGFR TKI (Tagrisso)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'drug',
    contextKeywords: ['egfr', 'flaura', 'adaura', 'laura', 'tagrisso', 'nsclc'],
    spokenAliases: ['tagrisso'],
    priority: 90
  },
  {
    term: 'pembrolizumab',
    expansion: 'Anti-PD-1 Monoclonal Antibody (Keytruda)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'drug',
    contextKeywords: ['pd-1', 'keytruda', 'keynote', 'checkpoint'],
    spokenAliases: ['pembro', 'keytruda'],
    priority: 88
  },
  {
    term: 'T-DXd',
    expansion: 'Trastuzumab Deruxtecan (Enhertu — HER2 ADC)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'drug',
    contextKeywords: ['her2', 'adc', 'destiny', 'enhertu', 'ild', 'pneumonitis'],
    spokenAliases: ['T DXd', 'trastuzumab deruxtecan', 'enhertu'],
    priority: 88
  },
  {
    term: 'amivantamab',
    expansion: 'EGFR-MET Bispecific Antibody (Rybrevant)',
    therapeuticArea: 'Oncology & Hematology',
    category: 'drug',
    contextKeywords: ['egfr', 'met', 'mariposa', 'papillon', 'rybrevant', 'lazertinib'],
    spokenAliases: ['ami', 'rybrevant'],
    priority: 86
  },

  // ================= Cardiology & Vascular =================
  {
    term: 'HFrEF',
    expansion: 'Heart Failure with Reduced Ejection Fraction (LVEF <= 40%)',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['ejection fraction', 'gdmt', 'arni', 'sglt2', 'heart failure'],
    spokenAliases: ['H-fref', 'HF ref'],
    priority: 94
  },
  {
    term: 'HFpEF',
    expansion: 'Heart Failure with Preserved Ejection Fraction (LVEF >= 50%)',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['preserved', 'diastolic', 'sglt2', 'semaglutide', 'finerenone', 'heart failure'],
    spokenAliases: ['H-fpef', 'HF pef'],
    priority: 94
  },
  {
    term: 'AFib',
    expansion: 'Atrial Fibrillation',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['ablation', 'anticoagulation', 'doac', 'stroke', 'cha2ds2'],
    spokenAliases: ['A-fib', 'AF', 'A fib'],
    priority: 92
  },
  {
    term: 'LVEF',
    expansion: 'Left Ventricular Ejection Fraction',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'biomarker',
    contextKeywords: ['echocardiogram', 'heart failure', 'hfref', 'hfpef', 'systolic'],
    spokenAliases: ['ejection fraction', 'L V E F'],
    priority: 88
  },
  {
    term: 'NT-proBNP',
    expansion: 'N-Terminal Pro-B-Type Natriuretic Peptide',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'biomarker',
    contextKeywords: ['natriuretic', 'heart failure', 'congestion', 'bnp'],
    spokenAliases: ['NT pro BNP', 'pro-BNP'],
    priority: 88
  },
  {
    term: 'TAVR',
    expansion: 'Transcatheter Aortic Valve Replacement',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'procedure',
    contextKeywords: ['aortic stenosis', 'valve', 'savr', 'structural heart'],
    spokenAliases: ['TAVI', 'T A V R'],
    priority: 86
  },
  {
    term: 'DOAC',
    expansion: 'Direct Oral Anticoagulant',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'class',
    contextKeywords: ['apixaban', 'rivaroxaban', 'afib', 'vte', 'bleeding', 'factor xi'],
    spokenAliases: ['NOAC', 'D O A C'],
    priority: 86
  },
  {
    term: 'PAH',
    expansion: 'Pulmonary Arterial Hypertension',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['pulmonary vascular', 'right heart', 'sotatercept', 'prostanoid', '6mwd'],
    spokenAliases: ['P A H'],
    priority: 86
  },
  {
    term: 'ATTR-CM',
    expansion: 'Transthyretin Amyloid Cardiomyopathy',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['amyloid', 'tafamidis', 'vutrisiran', 'acoramidis', 'pyp scan'],
    spokenAliases: ['ATTR cardiomyopathy', 'TTR amyloid'],
    priority: 86
  },
  {
    term: 'HCM',
    expansion: 'Hypertrophic Cardiomyopathy',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['obstructive', 'ohcm', 'mavacamten', 'aficamten', 'lvot', 'myosin'],
    spokenAliases: ['oHCM', 'H C M'],
    priority: 84
  },
  // COLLIDING ACRONYMS in Cardiology
  {
    term: 'AS',
    expansion: 'Aortic Stenosis',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['aortic valve', 'tavr', 'savr', 'gradient', 'echocardiogram'],
    spokenAliases: ['aortic stenosis'],
    priority: 82
  },
  {
    term: 'MS',
    expansion: 'Mitral Stenosis',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['mitral valve', 'rheumatic valve', 'valvuloplasty', 'commissurotomy'],
    spokenAliases: ['mitral stenosis'],
    priority: 70
  },
  {
    term: 'AD',
    expansion: 'Aortic Dissection',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['aorta', 'stanford type a', 'type b', 'tear', 'aneurysm'],
    spokenAliases: ['aortic dissection'],
    priority: 72
  },
  {
    term: 'PE',
    expansion: 'Pulmonary Embolism',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'disease',
    contextKeywords: ['dvt', 'vte', 'thrombectomy', 'anticoagulation', 'embolic'],
    spokenAliases: ['P E'],
    priority: 80
  },
  {
    term: 'RA',
    expansion: 'Right Atrium',
    therapeuticArea: 'Cardiology & Vascular',
    category: 'acronym',
    contextKeywords: ['right ventricle', 'atrium', 'pacing', 'hemodynamics', 'cvp'],
    spokenAliases: ['right atrium'],
    priority: 65
  },

  // ================= Neurology & Psychiatry =================
  // COLLIDING ACRONYM: AD in Neurology
  {
    term: 'AD',
    expansion: "Alzheimer's Disease",
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['alzheimer', 'amyloid', 'tau', 'lecanemab', 'donanemab', 'aria', 'mci', 'mmse', 'cognitive'],
    spokenAliases: ['A D', 'Alzheimers'],
    priority: 98
  },
  // COLLIDING ACRONYM: MS in Neurology
  {
    term: 'MS',
    expansion: 'Multiple Sclerosis',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['relapsing', 'rrms', 'spms', 'edss', 'demyelinating', 'ocrelizumab', 'ofatumumab', 'mri lesions'],
    spokenAliases: ['M S', 'multiple sclerosis'],
    priority: 98
  },
  {
    term: 'RRMS',
    expansion: 'Relapsing-Remitting Multiple Sclerosis',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['multiple sclerosis', 'relapse', 'dmt', 'arr', 'neda'],
    spokenAliases: ['R R M S'],
    priority: 88
  },
  {
    term: 'EDSS',
    expansion: 'Expanded Disability Status Scale',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'endpoint',
    contextKeywords: ['multiple sclerosis', 'disability progression', 'cdp', 'neurologic'],
    spokenAliases: ['E D S S'],
    priority: 86
  },
  {
    term: 'ARIA',
    expansion: 'Amyloid-Related Imaging Abnormalities (ARIA-E / ARIA-H)',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['amyloid', 'alzheimer', 'apoe4', 'edema', 'microhemorrhage', 'mri', 'lecanemab', 'donanemab'],
    spokenAliases: ['ARIA-E', 'ARIA-H'],
    priority: 92
  },
  {
    term: 'p-tau217',
    expansion: 'Phosphorylated Tau 217 Biomarker',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'biomarker',
    contextKeywords: ['alzheimer', 'tau', 'plasma biomarker', 'amyloid', 'cognitive'],
    spokenAliases: ['p-tau', 'phospho-tau', 'ptau 217'],
    priority: 86
  },
  {
    term: 'CDR-SB',
    expansion: 'Clinical Dementia Rating Sum of Boxes',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'endpoint',
    contextKeywords: ['alzheimer', 'dementia', 'cognition', 'mmse', 'adas-cog'],
    spokenAliases: ['CDR sum of boxes'],
    priority: 84
  },
  {
    term: 'MMSE',
    expansion: 'Mini-Mental State Examination',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'endpoint',
    contextKeywords: ['cognitive', 'dementia', 'alzheimer', 'moca'],
    spokenAliases: ['M M S E'],
    priority: 82
  },
  {
    term: 'PD',
    expansion: "Parkinson's Disease",
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['parkinson', 'dopamine', 'levodopa', 'dyskinesia', 'off time', 'alpha-synuclein'],
    spokenAliases: ['P D', 'Parkinsons'],
    priority: 88
  },
  {
    term: 'gMG',
    expansion: 'Generalized Myasthenia Gravis',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['myasthenia', 'achr', 'fcrn', 'efgartigimod', 'rozanolixizumab', 'mg-adl'],
    spokenAliases: ['generalized MG', 'G M G'],
    priority: 88
  },
  {
    term: 'FcRn',
    expansion: 'Neonatal Fc Receptor (Inhibitor Class)',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'class',
    contextKeywords: ['igg', 'myasthenia', 'cidp', 'efgartigimod', 'autoantibody'],
    spokenAliases: ['F C R N', 'FC RN'],
    priority: 85
  },
  {
    term: 'CGRP',
    expansion: 'Calcitonin Gene-Related Peptide',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'biomarker',
    contextKeywords: ['migraine', 'gepant', 'headache', 'erenumab', 'fremanezumab', 'rimegepant'],
    spokenAliases: ['C G R P'],
    priority: 88
  },
  {
    term: 'MDD',
    expansion: 'Major Depressive Disorder',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'disease',
    contextKeywords: ['depression', 'madrs', 'ham-d', 'trd', 'ssri', 'esketamine'],
    spokenAliases: ['M D D'],
    priority: 84
  },
  {
    term: 'lecanemab',
    expansion: 'Anti-Amyloid Protofibril Antibody (Leqembi)',
    therapeuticArea: 'Neurology & Psychiatry',
    category: 'drug',
    contextKeywords: ['alzheimer', 'leqembi', 'clarity ad', 'amyloid', 'aria'],
    spokenAliases: ['leqembi'],
    priority: 84
  },

  // ================= Immunology, Dermatology & Rheumatology =================
  // COLLIDING ACRONYM: AD in Dermatology / Immunology
  {
    term: 'AD',
    expansion: 'Atopic Dermatitis',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['eczema', 'easi', 'iga', 'pruritus', 'itch', 'skin', 'dupilumab', 'il-13', 'il-4', 'dermatology'],
    spokenAliases: ['A D', 'atopic derm'],
    priority: 98
  },
  // COLLIDING ACRONYM: PFS in Immunology / Biologics Delivery
  {
    term: 'PFS',
    expansion: 'Prefilled Syringe',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'procedure',
    contextKeywords: ['autoinjector', 'subcutaneous', 'injection', 'needle', 'device', 'self-administration'],
    spokenAliases: ['pre-filled syringe'],
    priority: 84
  },
  // COLLIDING ACRONYM: RA in Rheumatology
  {
    term: 'RA',
    expansion: 'Rheumatoid Arthritis',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['joints', 'acr20', 'das28', 'mtx', 'methotrexate', 'tnf', 'jak', 'synovitis'],
    spokenAliases: ['R A', 'rheumatoid'],
    priority: 96
  },
  // COLLIDING ACRONYM: AS in Rheumatology
  {
    term: 'AS',
    expansion: 'Ankylosing Spondylitis (Radiographic Axial Spondyloarthritis)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['axial', 'spondyloarthritis', 'axspa', 'basdai', 'asdas', 'hla-b27', 'il-17'],
    spokenAliases: ['r-axSpA', 'A S'],
    priority: 90
  },
  {
    term: 'PsO',
    expansion: 'Plaque Psoriasis',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['pasi', 'plaque', 'scalp', 'nail', 'il-23', 'il-17', 'tyk2'],
    spokenAliases: ['psoriasis', 'P S O'],
    priority: 94
  },
  {
    term: 'PsA',
    expansion: 'Psoriatic Arthritis',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['enthesitis', 'dactylitis', 'acr20', 'psoriasis', 'joints'],
    spokenAliases: ['P S A'],
    priority: 94
  },
  {
    term: 'HS',
    expansion: 'Hidradenitis Suppurativa',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['hurley', 'hiscr', 'nodules', 'draining tunnels', 'abscess'],
    spokenAliases: ['H S'],
    priority: 88
  },
  {
    term: 'SLE',
    expansion: 'Systemic Lupus Erythematosus',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'disease',
    contextKeywords: ['lupus', 'sri-4', 'bicla', 'type i interferon', 'anifrolumab', 'belimumab'],
    spokenAliases: ['lupus', 'S L E'],
    priority: 90
  },
  {
    term: 'EASI-75',
    expansion: 'Eczema Area and Severity Index 75% Improvement',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'endpoint',
    contextKeywords: ['atopic dermatitis', 'eczema', 'easi', 'easi-90', 'dermatology'],
    spokenAliases: ['EASI 75', 'easy 75'],
    priority: 92
  },
  {
    term: 'PASI-90',
    expansion: 'Psoriasis Area and Severity Index 90% Improvement',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'endpoint',
    contextKeywords: ['psoriasis', 'pasi', 'pasi-100', 'skin clearance'],
    spokenAliases: ['PASI 90', 'pasi 100'],
    priority: 90
  },
  {
    term: 'DLQI',
    expansion: 'Dermatology Life Quality Index',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'endpoint',
    contextKeywords: ['quality of life', 'dermatology', 'psoriasis', 'atopic dermatitis'],
    spokenAliases: ['D L Q I'],
    priority: 82
  },
  {
    term: 'JAK',
    expansion: 'Janus Kinase (Inhibitor)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'class',
    contextKeywords: ['upadacitinib', 'abrocitinib', 'tofacitinib', 'baricitinib', 'boxed warning'],
    spokenAliases: ['JAK inhibitor', 'JAKi', 'jack'],
    priority: 90
  },
  {
    term: 'TYK2',
    expansion: 'Tyrosine Kinase 2',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'biomarker',
    contextKeywords: ['deucravacitinib', 'psoriasis', 'allosteric', 'il-23'],
    spokenAliases: ['tick 2', 'T Y K 2'],
    priority: 85
  },
  {
    term: 'IL-17',
    expansion: 'Interleukin-17 (IL-17A / IL-17F Cytokine Pathway)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'biomarker',
    contextKeywords: ['secukinumab', 'ixekizumab', 'bimekizumab', 'psoriasis', 'spondyloarthritis'],
    spokenAliases: ['IL17', 'IL 17'],
    priority: 88
  },
  {
    term: 'IL-23',
    expansion: 'Interleukin-23 (p19 Subunit Pathway)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'biomarker',
    contextKeywords: ['risankizumab', 'guselkumab', 'tildrakizumab', 'mirikizumab', 'psoriasis', 'ibd'],
    spokenAliases: ['IL23', 'IL 23'],
    priority: 88
  },
  {
    term: 'dupilumab',
    expansion: 'Anti-IL-4Ralpha Monoclonal Antibody (Dupixent)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'drug',
    contextKeywords: ['dupixent', 'atopic dermatitis', 'asthma', 'eoe', 'copd', 'il-4', 'il-13'],
    spokenAliases: ['dupixent', 'dupi'],
    priority: 90
  },
  {
    term: 'upadacitinib',
    expansion: 'Selective JAK1 Inhibitor (Rinvoq)',
    therapeuticArea: 'Immunology & Dermatology',
    category: 'drug',
    contextKeywords: ['rinvoq', 'jak', 'atopic dermatitis', 'ra', 'psa', 'uc', 'crohn'],
    spokenAliases: ['rinvoq', 'upa'],
    priority: 86
  },

  // ================= Respiratory & Pulmonology =================
  {
    term: 'COPD',
    expansion: 'Chronic Obstructive Pulmonary Disease',
    therapeuticArea: 'Respiratory & Pulmonology',
    category: 'disease',
    contextKeywords: ['exacerbation', 'fev1', 'lama', 'laba', 'ics', 'emphysema', 'chronic bronchitis'],
    spokenAliases: ['C O P D'],
    priority: 96
  },
  {
    term: 'FEV1',
    expansion: 'Forced Expiratory Volume in 1 Second',
    therapeuticArea: 'Respiratory & Pulmonology',
    category: 'endpoint',
    contextKeywords: ['spirometry', 'lung function', 'asthma', 'copd', 'bronchodilator'],
    spokenAliases: ['F E V 1', 'FEV one'],
    priority: 92
  },
  {
    term: 'FeNO',
    expansion: 'Fractional Exhaled Nitric Oxide',
    therapeuticArea: 'Respiratory & Pulmonology',
    category: 'biomarker',
    contextKeywords: ['type 2 inflammation', 'asthma', 'eosinophil', 'ppb'],
    spokenAliases: ['F E N O', 'exhaled nitric oxide'],
    priority: 88
  },
  {
    term: 'IPF',
    expansion: 'Idiopathic Pulmonary Fibrosis',
    therapeuticArea: 'Respiratory & Pulmonology',
    category: 'disease',
    contextKeywords: ['fvc', 'antifibrotic', 'nintedanib', 'pirfenidone', 'nerandomilast', 'ild'],
    spokenAliases: ['I P F'],
    priority: 88
  },
  {
    term: 'TSLP',
    expansion: 'Thymic Stromal Lymphopoietin',
    therapeuticArea: 'Respiratory & Pulmonology',
    category: 'biomarker',
    contextKeywords: ['tezepelumab', 'severe asthma', 'epithelial alarmin'],
    spokenAliases: ['T S L P'],
    priority: 82
  },

  // ================= Gastroenterology =================
  {
    term: 'IBD',
    expansion: 'Inflammatory Bowel Disease',
    therapeuticArea: 'Gastroenterology',
    category: 'disease',
    contextKeywords: ['crohn', 'ulcerative colitis', 'endoscopy', 'calprotectin', 'mucosal healing'],
    spokenAliases: ['I B D'],
    priority: 96
  },
  {
    term: 'UC',
    expansion: 'Ulcerative Colitis',
    therapeuticArea: 'Gastroenterology',
    category: 'disease',
    contextKeywords: ['mayo score', 'rectal bleeding', 'endoscopy', 'pancolitis', 'colectomy'],
    spokenAliases: ['U C', 'ulcerative colitis'],
    priority: 94
  },
  // COLLIDING ACRONYM: CD in Gastroenterology vs Oncology
  {
    term: 'CD',
    expansion: "Crohn's Disease",
    therapeuticArea: 'Gastroenterology',
    category: 'disease',
    contextKeywords: ['ileal', 'cdai', 'ses-cd', 'fistula', 'stricture', 'bowel', 'ibd', 'ulcerative colitis'],
    spokenAliases: ['C D', 'Crohns'],
    priority: 94
  },
  {
    term: 'EoE',
    expansion: 'Eosinophilic Esophagitis',
    therapeuticArea: 'Gastroenterology',
    category: 'disease',
    contextKeywords: ['dysphagia', 'esophagus', 'eos/hpf', 'dupilumab', 'ppi', 'budesonide'],
    spokenAliases: ['E O E'],
    priority: 86
  },

  // ================= Ophthalmology =================
  {
    term: 'nAMD',
    expansion: 'Neovascular Age-Related Macular Degeneration (Wet AMD)',
    therapeuticArea: 'Ophthalmology',
    category: 'disease',
    contextKeywords: ['wet amd', 'vegf', 'cnv', 'fluid', 'oct', 'intravitreal', 'retina'],
    spokenAliases: ['wet AMD', 'neovascular AMD'],
    priority: 96
  },
  // COLLIDING ACRONYM: GA in Ophthalmology
  {
    term: 'GA',
    expansion: 'Geographic Atrophy',
    therapeuticArea: 'Ophthalmology',
    category: 'disease',
    contextKeywords: ['dry amd', 'rpe', 'faf', 'complement', 'pegcetacoplan', 'avacincaptad', 'retina'],
    spokenAliases: ['G A', 'geographic atrophy'],
    priority: 92
  },
  {
    term: 'DME',
    expansion: 'Diabetic Macular Edema',
    therapeuticArea: 'Ophthalmology',
    category: 'disease',
    contextKeywords: ['cst', 'vegf', 'diabetic retinopathy', 'oct', 'macula'],
    spokenAliases: ['D M E'],
    priority: 94
  },
  {
    term: 'BCVA',
    expansion: 'Best-Corrected Visual Acuity (ETDRS Letters)',
    therapeuticArea: 'Ophthalmology',
    category: 'endpoint',
    contextKeywords: ['etdrs', 'letters', 'vision', 'snellen', 'retina'],
    spokenAliases: ['B C V A', 'visual acuity'],
    priority: 92
  },
  {
    term: 'OCT',
    expansion: 'Optical Coherence Tomography',
    therapeuticArea: 'Ophthalmology',
    category: 'procedure',
    contextKeywords: ['retinal fluid', 'irf', 'srf', 'cst', 'macula', 'scan'],
    spokenAliases: ['O C T'],
    priority: 90
  },
  {
    term: 'VEGF',
    expansion: 'Vascular Endothelial Growth Factor',
    therapeuticArea: 'Ophthalmology',
    category: 'biomarker',
    contextKeywords: ['anti-vegf', 'aflibercept', 'faricimab', 'ranibizumab', 'ang-2', 'neovascular'],
    spokenAliases: ['anti-VEGF', 'veg F'],
    priority: 95
  },
  // COLLIDING ACRONYM: OS in Ophthalmology
  {
    term: 'OS',
    expansion: 'Oculus Sinister (Left Eye)',
    therapeuticArea: 'Ophthalmology',
    category: 'acronym',
    contextKeywords: ['left eye', 'od', 'ou', 'oculus', 'intraocular', 'retina', 'fellow eye'],
    spokenAliases: ['left eye'],
    priority: 82
  },
  {
    term: 'OD',
    expansion: 'Oculus Dexter (Right Eye)',
    therapeuticArea: 'Ophthalmology',
    category: 'acronym',
    contextKeywords: ['right eye', 'os', 'ou', 'oculus', 'retina'],
    spokenAliases: ['right eye'],
    priority: 82
  },

  // ================= Nephrology & Rare Disease =================
  {
    term: 'CKD',
    expansion: 'Chronic Kidney Disease',
    therapeuticArea: 'Nephrology & Rare Disease',
    category: 'disease',
    contextKeywords: ['egfr', 'uacr', 'albuminuria', 'dialysis', 'kdigo', 'renal', 'nephrology'],
    spokenAliases: ['C K D'],
    priority: 95
  },
  {
    term: 'eGFR',
    expansion: 'Estimated Glomerular Filtration Rate',
    therapeuticArea: 'Nephrology & Rare Disease',
    category: 'biomarker',
    contextKeywords: ['slope', 'kidney', 'creatinine', 'ckd', 'ckd-epi'],
    spokenAliases: ['e G F R', 'GFR'],
    priority: 94
  },
  {
    term: 'UACR',
    expansion: 'Urine Albumin-to-Creatinine Ratio',
    therapeuticArea: 'Nephrology & Rare Disease',
    category: 'biomarker',
    contextKeywords: ['albuminuria', 'proteinuria', 'kidney', 'ckd', 'mg/g'],
    spokenAliases: ['U A C R'],
    priority: 90
  },
  {
    term: 'IgAN',
    expansion: 'Immunoglobulin A Nephropathy',
    therapeuticArea: 'Nephrology & Rare Disease',
    category: 'disease',
    contextKeywords: ['gd-iga1', 'upcr', 'april', 'baff', 'sparsentan', 'iptacopan', 'kidney'],
    spokenAliases: ['IgA nephropathy', 'I G A N'],
    priority: 88
  },

  // ================= Medical Affairs, Regulatory & HEOR =================
  {
    term: 'KOL',
    expansion: 'Key Opinion Leader (Clinicians, NPs, PAs, Nurses & Healthcare Experts / HCPs)',
    therapeuticArea: 'Medical Affairs & HEOR',
    category: 'acronym',
    contextKeywords: ['advisory board', 'panelist', 'faculty', 'expert', 'advisor'],
    spokenAliases: ['K O L', 'KOLs', 'key opinion leader'],
    priority: 85
  },
  {
    term: 'RWE',
    expansion: 'Real-World Evidence',
    therapeuticArea: 'Medical Affairs & HEOR',
    category: 'acronym',
    contextKeywords: ['registry', 'claims', 'ehr', 'observational', 'rwd'],
    spokenAliases: ['R W E'],
    priority: 82
  },
  {
    term: 'HEOR',
    expansion: 'Health Economics and Outcomes Research',
    therapeuticArea: 'Medical Affairs & HEOR',
    category: 'acronym',
    contextKeywords: ['payer', 'cost-effectiveness', 'qaly', 'budget impact', 'icer'],
    spokenAliases: ['H E O R'],
    priority: 78
  },
  {
    term: 'REMS',
    expansion: 'Risk Evaluation and Mitigation Strategy',
    therapeuticArea: 'Medical Affairs & HEOR',
    category: 'acronym',
    contextKeywords: ['fda', 'safety monitoring', 'certification', 'registry'],
    spokenAliases: ['R E M S'],
    priority: 78
  },
  {
    term: 'PRO',
    expansion: 'Patient-Reported Outcome',
    therapeuticArea: 'Medical Affairs & HEOR',
    category: 'endpoint',
    contextKeywords: ['quality of life', 'questionnaire', 'symptom score', 'hrqol'],
    spokenAliases: ['PROs', 'P R O'],
    priority: 78
  }
];

export const ONTOLOGY_ATTRIBUTIONS: string[] = [
  'Allie Biomedical Abbreviation Database (DBCLS / MEDLINE — CC BY)',
  'OpenFDA & Drugs@FDA (U.S. FDA Drug Names & Pharmacologic Classes — Public Domain CC0)',
  'MeSH & NCI Thesaurus (U.S. NLM / NCI Terminology — Public Domain)',
  'MONDO Disease Ontology (Monarch Initiative — CC BY 4.0)'
];

export function getBuiltInOntologyStats(): BuiltInOntologyStats {
  return {
    termCount: BIOMEDICAL_SEED_TERMS.length,
    therapeuticAreas: Array.from(
      new Set(BIOMEDICAL_SEED_TERMS.map((t) => t.therapeuticArea))
    ),
    attributions: ONTOLOGY_ATTRIBUTIONS
  };
}
