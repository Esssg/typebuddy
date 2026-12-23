# TypeBuddy

눌린 키에 맞는 손 자세를 표시하고, 마우스 커서를 눈과 연결된 팔로 따라가는 데스크톱 펫입니다. Windows x64와 Apple Silicon Mac을 대상으로 개발합니다.

현재 버전은 `1.0.2` 미리보기 버전입니다. 기본 캐릭터와 설정·스킨 편집 기능을 구현했고 Apple Silicon Mac에서 실행과 데스크톱 통합 검사를 확인했습니다. 공개 배포용 서명·공증과 Windows 실기기 검증은 아직 완료되지 않았습니다. 최소 지원 OS 버전은 해당 검증 후 확정합니다.

설치 파일은 [GitHub Releases](https://github.com/Esssg/typebuddy/releases)의 **Assets**에서 제공합니다. Windows는 `windows-x64-setup.exe`, Apple Silicon Mac은 `mac-arm64-preview.zip`을 선택하세요. 첫 릴리스가 게시되기 전에는 다운로드 파일이 표시되지 않습니다.

## 개발 실행

필요한 도구:

- Node.js 22.12 이상인 22 계열과 npm
- Mac: Xcode Command Line Tools의 `swiftc`
- Windows: Visual Studio Build Tools의 C++ 도구와 Windows SDK. **x64 Native Tools Command Prompt** 또는 x64 MSVC 개발 환경에서 명령을 실행합니다.

프로젝트 폴더에서 실행합니다.

```sh
npm ci
npm run dev
```

`npm run dev`는 네이티브 입력 모듈과 화면을 빌드한 뒤 Electron 앱을 실행합니다. 최초 실행에는 설정 창이 열립니다. 다시 실행할 때 설정 창도 함께 열려면 다음 명령을 사용합니다.

```sh
npm run dev -- --settings
```

이미 빌드한 앱은 `npm start`로 실행할 수 있습니다. 이 명령은 소스를 다시 빌드하지 않습니다.

## 처음 사용할 때

1. 캐릭터의 보이는 부분을 왼쪽 버튼으로 끌면 위치가 바뀝니다.
2. 캐릭터를 우클릭하고 **설정**을 선택합니다. Mac 메뉴바 또는 Windows 트레이에서도 설정을 열 수 있습니다.
3. **기본 → 캐릭터**에서 치이카와·우사기·하치와레·모몽가·랏코를 선택합니다. 그림을 누르면 미리보기와 데스크톱 캐릭터가 함께 바뀌며, 재실행해도 선택을 유지합니다.
4. **기본**에서 크기, 흔들림, 항상 위에 고정, 위치 잠금을 설정합니다. 흔들림은 초기값이 **없음**이므로 강도를 올려야 보입니다.
5. **입력·움직임**에서 키 그룹과 눈·손 추적 범위를 정합니다.
6. 화면 밖으로 이동했거나 모니터를 분리했다면 메뉴바·트레이의 **위치 초기화**를 사용합니다.

위치 잠금은 드래그만 막습니다. 우클릭과 설정 접근은 유지됩니다. 설정 창을 닫아도 캐릭터는 실행되며, 앱을 끝내려면 우클릭 또는 메뉴바·트레이의 **종료**를 선택합니다.

키를 놓아도 각 손은 마지막으로 누른 자판 위치에 머뭅니다. 실제로 마우스를 움직이거나 클릭·스크롤하면 마우스 담당 손만 전환되고, 다른 손의 자판 자세는 유지됩니다. 설정 창에서 키를 누르면 미리보기와 떠 있는 캐릭터가 함께 반응합니다. 설정 이름 등 텍스트를 입력하거나 이미지 슬롯을 선택하는 키는 떠 있는 캐릭터에 전달하지 않습니다. 다른 앱에서의 키보드 반응에는 전역 입력 권한이 필요합니다.

### Mac 입력 모니터링 권한

다른 앱을 사용하는 동안의 키보드·클릭 반응에는 입력 모니터링 권한이 필요합니다. **정보·권한**에서 권한 요청 또는 시스템 설정 열기를 선택하고, macOS의 **개인정보 보호 및 보안 → 입력 모니터링**에서 실행 주체를 허용한 뒤 앱의 **다시 연결**을 누릅니다.

개발 실행에서는 `Electron`, 터미널 또는 `typebuddy-input` 도우미 등 개발 실행 주체가 표시될 수 있습니다. 서명한 배포 앱에서는 실제 TypeBuddy 앱과 포함된 도우미의 권한 동작을 별도로 검증해야 합니다. 권한이 없을 때 앱은 상태를 표시하고, 자동으로 권한 창을 반복해서 열지 않습니다.

로컬 ad-hoc 서명 미리보기를 새 빌드로 교체하면 macOS가 입력 권한을 다시 요구할 수 있습니다. **입력 권한 필요**가 뜨면 시스템 설정의 TypeBuddy 권한을 다시 허용한 뒤 **다시 연결**을 누르세요.

비밀번호 입력 등 macOS의 보안 입력 구간에서는 키보드 반응이 잠시 멈출 수 있습니다. Windows의 로그인·UAC 보안 화면과 보호된 게임 입력도 일반 작업 화면과 같은 동작을 보장하지 않습니다.

### 로그인 시 자동 실행

자동 실행은 설치된 앱에서 켜고 끌 수 있습니다. 개발용 `Electron` 실행 파일을 로그인 항목에 등록하지 않도록 개발 실행에서는 이 설정을 적용하지 않습니다. Mac에서는 서명·공증한 앱으로 실제 로그인 재실행과 OS 승인 상태를 검증해야 합니다. [Electron 로그인 항목 문서](https://www.electronjs.org/docs/latest/api/app#appsetloginitemsettingssettings-macos-windows)

## 이미지와 스킨

기본 제공 캐릭터는 치이카와(`parts_image/`), 우사기·하치와레·모몽가·랏코(`characters/`) 총 5종입니다. 모든 이미지와 관절 좌표를 설치 파일에 포함하므로 Downloads의 원본 폴더 없이 사용할 수 있습니다.

다섯 캐릭터의 팔은 몸 양옆에서 이어집니다. 손끝과 키·마우스 위치는 유지하며 기본 자세, 자판 자세, 마우스 추적과 클릭에 모두 적용합니다. 마우스 팔꿈치에서 손목·손등까지 같은 방향으로 이어지도록 연결하고, 추적과 좌우 클릭 때도 손목이 뒤로 꺾이지 않게 했습니다.

각 캐릭터의 스킨은 공통 부품 8장, 알파벳 키별 팔 26장, 좌·우 클릭 2장으로 구성됩니다. 숫자·특수키·기능키·숫자패드는 **입력·움직임**에서 그룹을 켜고 해당 이미지를 등록해 확장합니다. 등록하지 않은 키에는 해당 손의 기본 자세를 사용합니다.

**이미지** 설정에서 다음 작업을 할 수 있습니다.

- 빈 스킨 생성, 현재 스킨 복제, 이름 변경, 스킨 전환
- 각 부품 또는 키에 PNG 등록·교체·제거
- 알려진 파일명으로 이미지 일괄 등록
- 이미지 위치·배율과 눈·팔 관절 기준점 조정, 실시간 미리보기
- 필요한 이미지 목록을 텍스트로 내보내기
- 이미지와 매핑·관절 좌표를 `.typebuddy` 파일로 묶어 내보내거나 가져오기

기본 제공 캐릭터를 편집하면 먼저 ‘캐릭터 이름 사본’ 사용자 스킨으로 복제하므로 다섯 캐릭터의 원본은 유지됩니다. 빈 스킨은 몸 이미지를 먼저 등록하세요. 몸 이미지가 없는 초안도 저장되지만 공유용 스킨으로 내보낼 수는 없습니다.

이미지는 투명 PNG로 준비합니다. 기본 스킨은 모두 `1024×1024`의 같은 캔버스에서 원래 위치를 유지합니다. 파일은 한 장당 최대 8MB, 크기는 최대 `4096×4096`이며, 일괄 등록 전체 용량과 가져오는 스킨 파일은 최대 64MB입니다. `.typebuddy`는 이미지 데이터를 포함하는 버전 있는 JSON 형식입니다.

자세한 제작 규칙은 [제품 명세](PRODUCT_SPEC.md), 이미지 AI에 전달할 문구는 [이미지 생성 프롬프트](IMAGE_GENERATION_PROMPT.md)를 참고하세요. `parts_image/preview.html`은 제공받은 부품을 검사하는 별도 미리보기이며 앱 실행 화면은 아닙니다.

## 저장 위치와 입력 데이터

- 개발 실행: 프로젝트의 `.cache/user-data/`
- 설치 앱: Electron의 OS별 사용자 데이터 폴더. 일반적으로 Mac은 `~/Library/Application Support/TypeBuddy`, Windows는 `%APPDATA%\TypeBuddy` 아래입니다.
- 설정은 `settings.json`, 창 위치는 `position.json`, 사용자 스킨은 `skins/`에 저장합니다.
- 등록한 이미지는 앱 저장소에 복사하므로 외부 원본 파일을 옮겨도 스킨을 사용할 수 있습니다.

입력 모듈은 물리 키 ID·누름/뗌·마우스 버튼·휠만 전달합니다. 입력한 문장을 조합하거나 파일에 기록·전송하지 않습니다. 현재 눌림 상태와 각 팔의 마지막 키 ID를 메모리에서 자세 계산에 사용합니다. [네이티브 입력 모듈 설명](native/README.md)

## 검사와 빌드

```sh
npm run typecheck
npm test
npm run build
```

`npm run build`는 입력 모듈의 빌드와 자체 키 매핑 검사, React 화면과 Electron 메인·preload 빌드를 수행합니다. 단위 테스트는 키 상태·관절 계산·입력 프로토콜·스킨 저장과 가져오기를 검증합니다.

실제 창과 렌더러·IPC를 확인하는 검사는 격리된 임시 프로필에서 실행합니다. 그래픽 세션 접근이 허용된 환경이 필요합니다.

```sh
npm run dev -- --ui-check
```

`npm run test:desktop`도 같은 검사입니다. 결과는 `test-results/desktop-report.json`, 검사용 스크린샷은 같은 폴더에 저장됩니다. 이 검사는 합성된 키 이벤트로 앱의 연결을 확인하며, OS 입력 모니터링 권한을 승인하거나 실제 다른 앱의 입력을 수집하지 않습니다.

Mac용 앱 폴더:

```sh
npm run package:mac:preview
```

결과는 `release/mac-arm64/TypeBuddy.app`입니다. 로컬 개발용 ad-hoc 서명을 적용한 미리보기이며 Apple Developer ID 서명·공증을 받은 공개 배포본은 아닙니다. Intel Mac용 빌드는 제공하지 않습니다. 공개 배포용 빌드는 Developer ID와 공증 환경을 구성한 뒤 `npm run package:mac`으로 만듭니다. 해당 빌드는 hardened runtime을 유지합니다.

Windows x64 설치 파일은 **이 Mac에서도 만들 수 있습니다.**

```sh
npm run package:win
```

결과는 `release/TypeBuddy-1.0.2-windows-x64-setup.exe`입니다. 이 파일 하나만 Windows PC로 옮겨 실행하면 됩니다. 설치할 PC에 Node.js나 Visual Studio는 필요하지 않습니다. 설치 파일에 기본 스킨과 Windows 입력 모듈이 포함됩니다.

Mac에서 처음 빌드할 때 공식 llvm-mingw 교차 컴파일러를 `.cache/`에 내려받고 고정된 SHA-256을 확인합니다. 입력 모듈의 C++ 런타임은 정적으로 연결합니다. Windows에서 이 명령을 실행할 때는 기존처럼 x64 MSVC 개발 환경을 사용합니다. 설치 파일은 서명되지 않은 미리보기이며, Mac에서 생성한 결과가 Windows 실기기 설치·입력 검증을 대신하지는 않습니다.

## CI와 공개 배포 준비

[GitHub Actions 워크플로](.github/workflows/build.yml)는 push·pull request·수동 실행에서 Mac arm64와 Windows x64의 의존성 설치·타입 검사·단위 테스트·네이티브 빌드·패키징을 수행합니다. 일반 빌드의 산출물은 Actions artifact에 14일 동안 보관합니다.

Mac CI는 ARM 실행 서버 배정 지연을 피하도록 `macos-15-intel`에서 Apple Silicon arm64용 앱과 입력 도우미를 교차 빌드합니다. 실제 Apple Silicon 실행·입력 검증은 별도로 수행합니다.

`package.json` 버전과 같은 `v` 태그를 push하면 두 플랫폼의 빌드가 모두 성공한 뒤 GitHub Releases에 **미리보기(Pre-release)**를 자동 게시합니다. Windows `.exe`, Mac `.zip`, `SHA256SUMS.txt`가 Assets에 첨부됩니다. 릴리스 작업에만 `contents: write` 권한을 부여하며 GitHub가 제공하는 `GITHUB_TOKEN`을 사용하므로 별도 개인 토큰은 필요하지 않습니다.

예를 들어 `1.0.2`을 게시하려면 변경 사항을 커밋하고 `main`에 push한 뒤 다음을 실행합니다.

```sh
git tag v1.0.2
git push origin v1.0.2
```

진행 상태는 [Actions](https://github.com/Esssg/typebuddy/actions), 다운로드는 [Releases](https://github.com/Esssg/typebuddy/releases)에서 확인합니다. 태그와 앱 버전이 다르면 게시하지 않습니다. 다음 버전은 `npm version patch --no-git-tag-version` 등으로 `package.json`과 `package-lock.json`을 함께 갱신하고 커밋한 뒤 해당 버전 태그를 push하세요. 이미 게시한 태그에는 새 릴리스를 중복 생성하지 않습니다.

수동으로 게시하려면 GitHub 저장소의 **Releases → Draft a new release**에서 버전 태그를 고르고, 로컬 `release/`의 설치 파일을 첨부한 뒤 **This is a pre-release**를 선택하고 게시할 수도 있습니다. 수동으로 사용한 버전 태그를 자동 배포용으로 다시 사용하지 마세요.

버전 변경 규칙은 [AGENTS.md](AGENTS.md)를 따릅니다. 작은 수정은 PATCH, 호환되는 기능 추가는 MINOR, 호환되지 않는 변경은 MAJOR를 올립니다.

Mac `.app`은 실행 권한과 내부 심볼릭 링크를 보존하도록 먼저 `ditto` ZIP으로 묶어 artifact에 올립니다. 로컬에서도 다음과 같이 묶을 수 있습니다.

```sh
ditto -c -k --sequesterRsrc --keepParent release/mac-arm64/TypeBuddy.app release/TypeBuddy-mac-arm64-unsigned.zip
```

공개 릴리스 전에 남은 작업:

- Apple Developer ID로 앱과 도우미 서명 및 공증
- Windows 설치 파일 서명
- 배포 앱의 입력 모니터링 권한·자동 실행·절전 복귀·다중 모니터 실기기 검증
- Windows 키보드·마우스 입력과 설치·제거 검증
- 업데이트 배포 주소 연결. 현재 업데이트 확인은 배포 주소가 아직 없다는 안내를 표시합니다.
- 기본 스킨의 공개 사용·배포 권한 확인

CI 빌드 성공은 OS 권한 승인이나 실제 사용 환경의 입력 검증을 대신하지 않습니다.

이번 미리보기에서 확인한 결과와 남은 항목은 [검증 기록](VALIDATION.md)에 정리했습니다.

## 구조

```text
src/main/          창·트레이·권한·IPC·저장소
src/renderer/      투명 캐릭터 창과 설정 UI
src/core/          키 상태와 연결 팔 관절 계산
src/shared/        설정·스킨·입력 계약
native/            Mac Swift / Windows C++ 전역 입력 도우미
parts_image/       치이카와 기본 스킨 원본과 부품 미리보기
characters/        우사기·하치와레·모몽가·랏코 기본 제공 스킨
tests/             입력·관절·저장 회귀 검사
```
