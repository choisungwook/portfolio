// The one list of fields. The page draws a menu entry for each and the collector searches for each.
// Three queries per field: a run uses one, so three rounds cover all of them.
// With 15 fields and a run every 30 minutes, each field refreshes every 7.5 hours.
export const CATEGORIES = [
  { id: 'psychology', label: '심리·인간관계', queries: ['심리학', '인간관계', '자존감'] },
  { id: 'economy', label: '경제·재테크', queries: ['경제', '재테크', '주식 부동산'] },
  { id: 'brand', label: '기업·브랜드', queries: ['기업 이야기', '브랜드 스토리', '산업 분석'] },
  { id: 'world', label: '해외 반응', queries: ['해외 반응', '외국인 반응', '세계 이슈'] },
  { id: 'science', label: '과학·우주', queries: ['과학', '우주', '물리학'] },
  { id: 'tech', label: 'IT·AI', queries: ['인공지능 AI', 'IT 리뷰', '개발자 프로그래밍'] },
  { id: 'security', label: '정보 보안', queries: ['정보보안', '해킹 보안', '화이트해커'] },
  { id: 'education', label: '교육·공부법', queries: ['공부법', '교육', '영어 공부'] },
  { id: 'mystery', label: '미스터리·사건', queries: ['미스터리', '사건 사고', '범죄 실화'] },
  { id: 'career', label: '직장·커리어', queries: ['직장인', '이직 커리어', '취업 면접'] },
  { id: 'creator', label: '유튜브·바이럴', queries: ['유튜브 채널 키우기', '유튜브 알고리즘 상위 노출', '바이럴 마케팅'] },
  { id: 'animal', label: '동물', queries: ['강아지', '고양이', '동물 다큐'] },
  { id: 'business', label: '창업·사업', queries: ['창업', '자영업', '사업 노하우'] },
  { id: 'music', label: '음악', queries: ['노래 커버', '음악 라이브', '플레이리스트'] },
  { id: 'travel', label: '여행', queries: ['여행 브이로그', '해외여행', '국내여행'] },
];
