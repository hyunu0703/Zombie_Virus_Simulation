# Zombie_Virus_Simulation
바이브코딩 웹게임 
https://hyunu0703.github.io/Zombie_Virus_Simulation/

로컬 검증 (Node.js 22 이상):

```powershell
node --test tests/simulation.test.cjs
node tests/browser.test.cjs
```

브라우저 검증은 임시 로컬 서버와 헤드리스 Chrome을 사용합니다. Chrome 설치 경로가 기본 Windows 경로와 다르면 `CHROME_BIN` 환경 변수로 지정합니다.
