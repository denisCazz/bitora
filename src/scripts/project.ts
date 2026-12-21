/**
 * Quello che il visitatore ha detto della sua attività (nome, settore, pezzi
 * scelti) segue la persona da un punto all'altro del sito: così non lo riscrive
 * e arriva insieme alla richiesta. Resta nella scheda del browser finché è aperta.
 */
import type { SectorId } from '../lib/studio/catalog';

export interface Project {
  business?: string;
  city?: string;
  sector?: SectorId;
  /** Riepilogo leggibile da allegare alla richiesta. */
  summary?: string;
}

const KEY = 'bitora:project';
let memory: Project = {};

export function getProject(): Project {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || 'null') ?? memory;
  } catch {
    return memory;
  }
}

export function setProject(patch: Project) {
  memory = { ...getProject(), ...patch };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    /* archiviazione disattivata: vale per questa pagina */
  }
  document.dispatchEvent(new CustomEvent('bitora:project'));
}
