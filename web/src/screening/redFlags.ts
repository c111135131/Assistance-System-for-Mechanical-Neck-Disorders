// 紅旗問卷：任何一題回答「是」，就建議先就醫，並鎖住所有訓練。

export interface RedFlagQuestion {
  id: string;
  text: string;
}

export const RED_FLAG_QUESTIONS: RedFlagQuestion[] = [
  { id: 'trauma', text: '最近頭頸部曾受到外傷（車禍、跌倒、撞擊）後才開始痛' },
  { id: 'armNeuro', text: '手臂或手出現麻木、刺痛、無力，或症狀越來越嚴重' },
  { id: 'myelopathy', text: '走路不穩、手變得笨拙（例如扣釦子困難），或大小便控制改變' },
  { id: 'vascular', text: '轉頭或抬頭時頭暈、快昏倒、視線模糊或看到兩個影像、說話或吞嚥困難' },
  { id: 'cancer', text: '不明原因體重減輕，或曾經罹患癌症' },
  { id: 'infection', text: '發燒、畏寒或全身不舒服' },
  { id: 'nightPain', text: '夜間或休息時持續劇痛，換姿勢也無法緩解' },
  { id: 'suddenSevere', text: '突然出現從未有過的劇烈頭痛或頸痛' },
];

/** 每次訓練前的快速檢查 */
export const QUICK_CHECK_QUESTIONS: RedFlagQuestion[] = [
  { id: 'newArmSymptoms', text: '今天手臂或手有新的麻木、刺痛或無力嗎？' },
  { id: 'dizziness', text: '今天轉頭時會頭暈或視線異常嗎？' },
];

export type RedFlagAnswers = Record<string, boolean>;

export interface RedFlagResult {
  answers: RedFlagAnswers;
  positive: boolean;
  /** 回答「是」的題目文字 */
  reasons: string[];
}

export function evaluateRedFlags(
  answers: RedFlagAnswers,
  questions: RedFlagQuestion[] = RED_FLAG_QUESTIONS,
): RedFlagResult {
  const reasons = questions.filter((q) => answers[q.id] === true).map((q) => q.text);
  return { answers, positive: reasons.length > 0, reasons };
}

/** 所有題目都作答了才能送出 */
export function allAnswered(answers: RedFlagAnswers, questions: RedFlagQuestion[] = RED_FLAG_QUESTIONS): boolean {
  return questions.every((q) => typeof answers[q.id] === 'boolean');
}
