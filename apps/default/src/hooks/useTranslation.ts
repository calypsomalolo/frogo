import { useState, useCallback } from 'react';

export type Language = {
  code: string;
  label: string;
  nativeLabel: string;
  flag: string;
};

export const LANGUAGES: Language[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', flag: '🇺🇸' },
  { code: 'ja', label: 'Japanese', nativeLabel: '日本語', flag: '🇯🇵' },
  { code: 'zh', label: 'Chinese (Simplified)', nativeLabel: '中文', flag: '🇨🇳' },
  { code: 'ko', label: 'Korean', nativeLabel: '한국어', flag: '🇰🇷' },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', flag: '🇪🇸' },
  { code: 'fr', label: 'French', nativeLabel: 'Français', flag: '🇫🇷' },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', flag: '🇩🇪' },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', flag: '🇧🇷' },
  { code: 'tl', label: 'Filipino', nativeLabel: 'Filipino', flag: '🇵🇭' },
];

const SAFETY_CARD_TEXT = `
CALYPSO CRUISES — BOAT SAFETY CARD

WELCOME ABOARD
Please read this safety card carefully before departure.

LIFE JACKETS
- Life jackets are located under the seats and in storage compartments
- Children must wear life jackets at all times while on deck
- Crew will demonstrate how to wear a life jacket before departure
- Always fasten all straps securely

EMERGENCY PROCEDURES
- In an emergency, follow all crew instructions immediately
- Muster station is at the main deck near the stern
- Do not panic — remain calm and listen to the crew

FIRE SAFETY
- No smoking anywhere on the vessel
- Fire extinguishers are located throughout the boat
- If you see smoke or fire, alert crew immediately

DECK SAFETY
- Stay seated or hold the railing while the vessel is underway
- Stay within the rails at all times
- No fins or snorkel gear on the deck
- Children must be assisted on stairs
- Closed-toe shoes required at the dock

MAN OVERBOARD
- If someone falls overboard, shout "MAN OVERBOARD" immediately
- Point continuously at the person in the water
- Do not jump in — alert crew immediately

SNORKELING & SWIMMING SAFETY
- Always use the buddy system
- Do not dive below the surface
- Do not swim under or in front of the boat
- Stay within shouting distance of the vessel
- Flotation devices (belts, noodles, boogie boards) are available
- Hand signals: OK = fist on head / Distress = wave both hands above head

MARINE CONSERVATION
- Maintain 5 feet minimum depth over reef
- Stay 15 feet from Molokini crater wall
- Do not touch coral, feed fish, or collect any marine life
- $10,000 fine for touching sea turtles (federally protected)

SEASICKNESS
- Go to the lower deck for more stability
- Ginger ale is available
- Watch the horizon
- Avoid staying in enclosed spaces

ALCOHOL POLICY
- All water activities must be completed before alcohol is served
- No guests may enter the water after consuming alcohol

EMERGENCY CONTACTS
- USCG Maalaea Station: 808-304-0068
- Management: 808-269-9606 / 808-352-5421
- VHF Channel 16

Thank you for sailing with us. Our crew is here to ensure your safety and enjoyment.
`;

// ─── Static UI string translations ───────────────────────────────────────────
// Pre-translated so the checkbox/button are always instant, no API call needed.

export type AcknowledgeStrings = {
  checkboxLabel: string;       // "I have read and understand the …"
  safetyCardLabel: string;     // "Calypso Safety Card"
  safetyCardSubLabel: string;  // "including Boat Safety & Snorkel / Swim Tips"
  confirmButton: string;       // "I Understand – Done"
  pendingButton: string;       // "Check the box above to confirm"
  thankYouTitle: string;       // "Thank You!"
  thankYouBody: string;        // "You have acknowledged …"
  closeWindow: string;         // "Close Window"
  backHome: string;            // "Back to Home"
};

export const ACKNOWLEDGE_STRINGS: Record<string, AcknowledgeStrings> = {
  en: {
    checkboxLabel: 'I have read and understand the',
    safetyCardLabel: 'Calypso Safety Card',
    safetyCardSubLabel: 'including Boat Safety & Snorkel / Swim Tips',
    confirmButton: 'I Understand – Done',
    pendingButton: 'Check the box above to confirm',
    thankYouTitle: 'Thank You!',
    thankYouBody: 'You have acknowledged the Calypso Safety Card.\nYou may now close this page and enjoy your trip!',
    closeWindow: 'Close Window',
    backHome: 'Back to Home',
  },
  ja: {
    checkboxLabel: '私は次の内容を読み、理解しました:',
    safetyCardLabel: 'カリプソ安全カード',
    safetyCardSubLabel: 'ボート安全・シュノーケリング/水泳のヒントを含む',
    confirmButton: '理解しました – 完了',
    pendingButton: '上のチェックボックスにチェックを入れてください',
    thankYouTitle: 'ありがとうございます！',
    thankYouBody: 'カリプソ安全カードを確認しました。\nこのページを閉じて、ご旅行をお楽しみください。',
    closeWindow: 'ウィンドウを閉じる',
    backHome: 'ホームに戻る',
  },
  zh: {
    checkboxLabel: '我已阅读并理解以下内容：',
    safetyCardLabel: '卡吕普索安全须知',
    safetyCardSubLabel: '包括船上安全及浮潜/游泳提示',
    confirmButton: '我已了解 – 完成',
    pendingButton: '请勾选上方的复选框确认',
    thankYouTitle: '谢谢！',
    thankYouBody: '您已确认卡吕普索安全须知。\n现在您可以关闭此页面，享受您的旅程！',
    closeWindow: '关闭窗口',
    backHome: '返回首页',
  },
  ko: {
    checkboxLabel: '다음 내용을 읽고 이해했습니다:',
    safetyCardLabel: '칼립소 안전 카드',
    safetyCardSubLabel: '보트 안전 및 스노클링/수영 팁 포함',
    confirmButton: '이해했습니다 – 완료',
    pendingButton: '위의 체크박스를 선택하여 확인하세요',
    thankYouTitle: '감사합니다!',
    thankYouBody: '칼립소 안전 카드를 확인하셨습니다.\n이 페이지를 닫고 여행을 즐기세요!',
    closeWindow: '창 닫기',
    backHome: '홈으로 돌아가기',
  },
  es: {
    checkboxLabel: 'He leído y comprendo lo siguiente:',
    safetyCardLabel: 'Tarjeta de Seguridad de Calypso',
    safetyCardSubLabel: 'incluyendo Seguridad en Barco y Consejos de Snorkel/Natación',
    confirmButton: 'Entendido – Listo',
    pendingButton: 'Marque la casilla de arriba para confirmar',
    thankYouTitle: '¡Gracias!',
    thankYouBody: 'Ha confirmado la Tarjeta de Seguridad de Calypso.\n¡Ahora puede cerrar esta página y disfrutar su viaje!',
    closeWindow: 'Cerrar Ventana',
    backHome: 'Volver al Inicio',
  },
  fr: {
    checkboxLabel: "J'ai lu et compris ce qui suit :",
    safetyCardLabel: 'Carte de Sécurité Calypso',
    safetyCardSubLabel: 'incluant la Sécurité en Bateau et les Conseils de Plongée/Natation',
    confirmButton: "J'ai Compris – Terminé",
    pendingButton: 'Cochez la case ci-dessus pour confirmer',
    thankYouTitle: 'Merci !',
    thankYouBody: 'Vous avez pris connaissance de la Carte de Sécurité Calypso.\nVous pouvez fermer cette page et profiter de votre voyage !',
    closeWindow: 'Fermer la Fenêtre',
    backHome: "Retour à l'Accueil",
  },
  de: {
    checkboxLabel: 'Ich habe Folgendes gelesen und verstanden:',
    safetyCardLabel: 'Calypso Sicherheitskarte',
    safetyCardSubLabel: 'einschließlich Bootsicherheit und Schnorchel-/Schwimmtipps',
    confirmButton: 'Ich Verstehe – Fertig',
    pendingButton: 'Aktivieren Sie das obige Kontrollkästchen zur Bestätigung',
    thankYouTitle: 'Vielen Dank!',
    thankYouBody: 'Sie haben die Calypso Sicherheitskarte bestätigt.\nSie können diese Seite nun schließen und Ihre Reise genießen!',
    closeWindow: 'Fenster Schließen',
    backHome: 'Zurück zur Startseite',
  },
  pt: {
    checkboxLabel: 'Li e compreendi o seguinte:',
    safetyCardLabel: 'Cartão de Segurança Calypso',
    safetyCardSubLabel: 'incluindo Segurança no Barco e Dicas de Snorkel/Natação',
    confirmButton: 'Entendi – Concluído',
    pendingButton: 'Marque a caixa acima para confirmar',
    thankYouTitle: 'Obrigado!',
    thankYouBody: 'Você confirmou o Cartão de Segurança Calypso.\nAgora você pode fechar esta página e aproveitar sua viagem!',
    closeWindow: 'Fechar Janela',
    backHome: 'Voltar ao Início',
  },
  tl: {
    checkboxLabel: 'Nabasa at naunawaan ko ang sumusunod:',
    safetyCardLabel: 'Calypso Safety Card',
    safetyCardSubLabel: 'kasama ang Kaligtasan sa Bangka at Mga Tip sa Snorkeling/Paglangoy',
    confirmButton: 'Naiintindihan Ko – Tapos',
    pendingButton: 'Lagyan ng tsek ang kahon sa itaas para kumpirmahin',
    thankYouTitle: 'Salamat!',
    thankYouBody: 'Nakumpirma mo na ang Calypso Safety Card.\nMaaari mo na itong isara at i-enjoy ang iyong biyahe!',
    closeWindow: 'Isara ang Window',
    backHome: 'Bumalik sa Home',
  },
};

export type TranslationState = {
  status: 'idle' | 'loading' | 'success' | 'error';
  translatedText: string | null;
  error: string | null;
};

export function useTranslation() {
  const [state, setState] = useState<TranslationState>({
    status: 'idle',
    translatedText: null,
    error: null,
  });

  const translate = useCallback(async (targetLanguage: Language) => {
    if (targetLanguage.code === 'en') {
      setState({ status: 'success', translatedText: SAFETY_CARD_TEXT.trim(), error: null });
      return;
    }

    setState({ status: 'loading', translatedText: null, error: null });

    try {
      // Split text into sections and translate each via MyMemory free API
      const sections = SAFETY_CARD_TEXT.trim().split('\n\n');
      const translatedSections: string[] = [];

      for (const section of sections) {
        if (!section.trim()) { translatedSections.push(''); continue; }
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(section.trim())}&langpair=en|${targetLanguage.code}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Translation request failed (${res.status})`);
        const data = await res.json();
        const t = data?.responseData?.translatedText ?? section.trim();
        translatedSections.push(t);
      }

      setState({ status: 'success', translatedText: translatedSections.join('\n\n'), error: null });
    } catch (err: any) {
      setState({
        status: 'error',
        translatedText: null,
        error: err?.message ?? 'Translation unavailable. Please try again.',
      });
    }
  }, []);

  const reset = useCallback(() => {
    setState({ status: 'idle', translatedText: null, error: null });
  }, []);

  return { ...state, translate, reset };
}
