// NEET PG plan data.
// Question estimates: Careers360 trend estimates for the 180-question pattern (NBEMS publishes no official weightage).
// Marks = questions × 4 (+4 / −1 marking). Topics are starting checklists — fully editable in the app.

export const EXAM_DEFAULT = '2027-08-15'; // not announced yet — editable in the app
export const SOURCE_NOTE = 'Estimated questions out of 180 from past-paper trends (Careers360). NBEMS does not publish official weightage.';

const S = (id, name, group, lo, hi, topics) => ({ id, name, group, lo, hi, q: (lo + hi) / 2, topics });

export const SUBJECTS = [
  S('med', 'General Medicine', 'Clinical', 36, 41, ['Cardiology', 'Respiratory', 'Gastroenterology & Liver', 'Nephrology', 'Endocrinology', 'Neurology', 'Haematology', 'Infectious diseases', 'Rheumatology', 'Fluids, electrolytes & ABG', 'Toxicology & emergencies', 'Oncology basics', 'Genetics & geriatrics']),
  S('surg', 'General Surgery', 'Clinical', 27, 32, ['Trauma & burns', 'Shock, fluids & nutrition', 'Breast', 'Thyroid & endocrine surgery', 'Oesophagus & stomach', 'Hepatobiliary & pancreas', 'Small & large bowel', 'Hernia & abdominal wall', 'Vascular', 'Urology', 'Paediatric surgery', 'Head & neck, skin, plastics', 'Neurosurgery & cardiothoracic basics']),
  S('obg', 'Obstetrics & Gynaecology', 'Clinical', 23, 27, ['Anatomy & physiology of reproduction', 'Antenatal care & screening', 'Normal labour', 'Abnormal labour & malpresentations', 'Medical disorders in pregnancy', 'Hypertension & diabetes in pregnancy', 'APH & PPH', 'Puerperium & lactation', 'Contraception', 'Infertility & menstrual disorders', 'Gynae oncology', 'Fibroids, prolapse, infections']),
  S('path', 'Pathology', 'Para-clinical', 11, 14, ['Cell injury & adaptation', 'Inflammation & repair', 'Haemodynamics', 'Immunity & amyloidosis', 'Neoplasia', 'Genetics', 'RBC & anaemias', 'WBC & lymphomas', 'Haemostasis & transfusion', 'CVS & respiratory', 'GIT, liver & kidney', 'CNS, bone, endocrine']),
  S('psm', 'Community Medicine (PSM)', 'Para-clinical', 11, 14, ['Concepts of health', 'Epidemiology & study designs', 'Screening', 'Biostatistics', 'Communicable diseases', 'Non-communicable diseases', 'National health programmes', 'Nutrition', 'MCH & demography', 'Environment & occupational health', 'Health care system & planning', 'Biomedical waste & disasters']),
  S('pharm', 'Pharmacology', 'Para-clinical', 11, 13, ['General pharmacology', 'ANS', 'CVS & renal drugs', 'CNS drugs', 'Autacoids & NSAIDs', 'Endocrine drugs', 'Antimicrobials', 'Antitubercular & antileprotic', 'Antivirals, antifungals, antiparasitic', 'Anticancer & immunomodulators', 'Blood & GIT drugs', 'Respiratory & miscellaneous']),
  S('anat', 'Anatomy', 'Pre-clinical', 9, 11, ['General anatomy & embryology', 'Histology', 'Upper limb', 'Lower limb', 'Thorax', 'Abdomen & pelvis', 'Head & neck', 'Neuroanatomy', 'Genetics']),
  S('paed', 'Paediatrics', 'Clinical', 9, 11, ['Growth & development', 'Nutrition & malnutrition', 'Immunisation', 'Neonatology', 'Genetic & metabolic disorders', 'Paediatric infections', 'CVS & respiratory', 'Neuro & renal', 'Haemato-oncology', 'Emergencies & IMNCI']),
  S('phys', 'Physiology', 'Pre-clinical', 7, 9, ['General & cell physiology', 'Nerve & muscle', 'Blood', 'CVS', 'Respiratory', 'Renal', 'GIT', 'Endocrine & reproduction', 'CNS & special senses']),
  S('micro', 'Microbiology', 'Para-clinical', 7, 9, ['General microbiology', 'Immunology', 'Systemic bacteriology', 'Virology', 'Mycology', 'Parasitology', 'Hospital infection & lab diagnosis']),
  S('ortho', 'Orthopaedics', 'Clinical', 7, 9, ['Fracture basics & healing', 'Upper limb trauma', 'Lower limb trauma', 'Spine & pelvis', 'Bone infections & TB', 'Bone tumours', 'Metabolic bone disease', 'Paediatric ortho', 'Nerve injuries & sports injuries']),
  S('radio', 'Radiology', 'Clinical', 7, 9, ['Physics & radiation safety', 'Contrast media', 'Chest imaging', 'Abdominal imaging', 'Neuroimaging', 'Musculoskeletal imaging', 'Radiotherapy & nuclear medicine']),
  S('ent', 'ENT', 'Clinical', 7, 9, ['Ear anatomy & physiology', 'Hearing tests', 'Ear diseases', 'Nose & sinuses', 'Pharynx', 'Larynx', 'Head & neck tumours']),
  S('ophth', 'Ophthalmology', 'Clinical', 7, 9, ['Anatomy & optics', 'Conjunctiva & cornea', 'Lens & cataract', 'Uvea', 'Glaucoma', 'Retina', 'Neuro-ophthalmology', 'Squint & orbit', 'Community ophthalmology']),
  S('bio', 'Biochemistry', 'Pre-clinical', 4, 6, ['Enzymes', 'Carbohydrate metabolism', 'Lipid metabolism', 'Protein & amino acids', 'Vitamins & minerals', 'Molecular biology', 'Heme & purines']),
  S('anaes', 'Anaesthesia', 'Clinical', 4, 6, ['Pre-op assessment', 'Inhalational agents', 'IV agents & muscle relaxants', 'Local & regional anaesthesia', 'Airway & equipment', 'CPR & ICU']),
  S('fmt', 'Forensic Medicine', 'Para-clinical', 4, 5, ['Legal procedures & IPC/BNS', 'Identification', 'Death & postmortem changes', 'Injuries', 'Asphyxia', 'Sexual offences', 'Toxicology']),
  S('derm', 'Dermatology', 'Clinical', 4, 5, ['Basics & lesions', 'Infections & infestations', 'Papulosquamous disorders', 'Vesiculobullous disorders', 'Leprosy', 'STDs', 'Pigmentation & hair, nails']),
  S('psych', 'Psychiatry', 'Clinical', 4, 5, ['Basics & classification', 'Schizophrenia & psychosis', 'Mood disorders', 'Anxiety & OCD', 'Substance use', 'Child psychiatry', 'Psychopharmacology & therapy']),
].sort((a, b) => b.q - a.q);

export const marks = (s) => `${s.lo * 4}–${s.hi * 4}`;
