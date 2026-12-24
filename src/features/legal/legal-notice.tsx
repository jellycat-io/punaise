// The legal notice in the page's language: legal prose, one component per language.
import { useLocale } from '@/app/navigation.ts';
import { LegalNoticeEn } from './legal-notice.en.tsx';
import { LegalNoticeFr } from './legal-notice.fr.tsx';

export const LegalNotice = () => (useLocale() === 'fr' ? <LegalNoticeFr /> : <LegalNoticeEn />);
