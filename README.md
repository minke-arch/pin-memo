# 📌 pin-memo

Claude Code 입력창 위에 붙는 할 일 메모예요. `/m 할 일`로 추가하고, 각 줄의 버튼으로 체크·복사·고치기·지우기를 해요. 새 세션이나 다른 폴더에서 열어도 **같은 목록**이 보여요.

![pin-memo 사용법](docs/usage.png)

## 설치

Claude Code 2.1.287 이상이 필요해요.

**터미널의 Claude Code 입력창에서**

```
/plugin install pin-memo --marketplace minke-arch/pin-memo
```

`Add marketplace?`가 나오면 `y`, 설치 범위는 맨 위의 user를 고르고 Enter를 누르면 끝이에요.

**셸에서**

```
claude plugin install pin-memo --marketplace minke-arch/pin-memo
```

**데스크톱 앱에서** (`/plugin`이 동작하지 않을 때)

입력창 옆 **+** → **Plugins** → **Add marketplace**에 `minke-arch/pin-memo` 입력 → **Add plugin**.

## 사용법

| 할 일 | 방법 |
|---|---|
| 추가 | `/m 공지 올리기` (모든 메모가 `[  ]` 체크박스 할 일이 돼요) |
| 체크 / 해제 | 줄 옆 `[  ]` 클릭 → `[X]` |
| 복사 | `⧉` 클릭 (여러 줄 메모도 전체가 복사돼요) |
| 고치기 | `✎` 클릭 → 입력창에 `/m edit 번호 내용`이 채워져요 → 고치고 Enter |
| 지우기 | `✕` 클릭 (바로 지워지고 되돌릴 수 없어요. 마지막 메모까지 지우면 다음 메모는 1번부터) |
| 접기 / 펼치기 | 제목 줄 오른쪽 끝 `▾` 클릭 → 제목 한 줄(개수·완료 수)만 남아요. `▸` 클릭으로 다시 펼쳐요. `/m 접기`, `/m 펼치기`도 돼요 |
| 목록을 글로 보기 | `/m list` |
| 전부 지우기 | `/m clear` (다음 메모는 1번부터 다시) |
| 도움말 | `/m help` |

`/m clear 책상`처럼 명령어 뒤에 다른 글이 붙으면 그냥 할 일로 추가돼요.

## 알아 둘 점

- **모든 세션 공유**: 메모는 이 컴퓨터의 Claude Code 하나에 한 목록으로 저장돼요. 다른 세션에서 고친 내용은 몇 초 안에 반영돼요.
- **Claude에게 보내지지 않아요**: 메모는 내 화면에만 보이고 대화에 들어가지 않아요.
- **한도**: 최대 100개, 메모 하나에 2,000자까지.
- **색**: 앱의 밝은·어두운 테마를 따라가요.
- **하는 일의 범위**: 이 mod 전용 저장소에 메모를 읽고 쓰고, 입력창 위에 그리고, 입력창 채우기·클립보드 복사만 해요. 네트워크·파일·모델 호출은 없어요.

## 출처와 라이선스

[YeonwooSung/my-claude-code-mods](https://github.com/YeonwooSung/my-claude-code-mods/tree/main/pin-memo)의 `pin-memo` 0.1.2를 고친 버전이에요. 원본과 같이 [Apache License 2.0](LICENSE)을 따르고, 고친 내용은 [CHANGES.md](CHANGES.md)에 적어 두었어요.
