// The privacy notice in the page's language: legal prose, one component per language.
import { useLocale } from '@/app/navigation.ts';
import { PrivacyNoticeEn } from './privacy-notice.en.tsx';
import { PrivacyNoticeFr } from './privacy-notice.fr.tsx';

export const PrivacyNotice = () => (useLocale() === 'fr' ? <PrivacyNoticeFr /> : <PrivacyNoticeEn />);
