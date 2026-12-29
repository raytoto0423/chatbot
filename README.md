# 성격 분석 챗봇 (카카오 오픈빌더 스킬 서버)
- 실행: `npm start` (PORT, DB_PATH 환경변수) / 테스트: `npm test` / 통계: `npm run report`
- 스킬 URL: `<공개주소>/skill/personality`

## 24시간 운영 (Render)
1. 이 폴더를 GitHub 저장소로 올린다.
2. Render > New > Blueprint > 저장소 선택 (`render.yaml` 사용). 디스크(/data)에 DB가 저장되므로 유료(starter) 플랜이 필요하다. 무료 플랜은 재시작 시 데이터가 사라지고 잠들기도 한다.
3. 배포 후 나온 주소 + `/skill/personality` 를 오픈빌더 스킬 URL에 넣고 재배포.
4. 대화 기능: Render의 Environment에 `GEMINI_API_KEY`를 넣는다(모델은 `GEMINI_MODEL`, 기본 gemini-3.5-flash-lite). 키가 없으면 "준비 중"이라고 답한다.
