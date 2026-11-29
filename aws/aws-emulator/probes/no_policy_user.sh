#!/usr/bin/env bash
# 정책이 하나도 없는 IAM 사용자의 access key로 s3 list-buckets를 호출한다.
# 실제 AWS는 권한이 없으므로 AccessDenied여야 한다. 키는 화면에 출력하지 않고 끝나면 지운다.
set -u

# 1. IAM 사용자 생성
# attach-user-policy, put-user-policy, 그룹 추가를 하지 않으므로 이 사용자의 권한은 0개다
USER_NAME="no-policy-user-$(date +%s)"
aws iam create-user --user-name "$USER_NAME" >/dev/null

# 2. 이 사용자의 access key 생성
read -r KEY_ID SECRET <<<"$(aws iam create-access-key --user-name "$USER_NAME" --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text)"

# 3. 실제 AWS에서는 새 키가 전파될 때까지 기다린다 (emulator는 0초)
sleep "${IAM_PROPAGATION_SECONDS:-0}"

# 4. 새 키로 list-buckets 호출
# 환경 변수 키가 우선하지만, 다른 프로파일 설정이 섞이지 않도록 프로파일과 키 파일 변수를 함께 비운다
# AWS_ENDPOINT_URL은 그대로라 요청 대상은 바뀌지 않는다
echo "list-buckets as $USER_NAME (no policy):"
env -u AWS_PROFILE -u AWS_SHARED_CREDENTIALS_FILE AWS_ACCESS_KEY_ID="$KEY_ID" AWS_SECRET_ACCESS_KEY="$SECRET" \
  aws s3api list-buckets --query 'length(Buckets)' 2>&1 | sed 's/^/  /'

# 5. 정리: 키를 먼저 지워야 사용자를 지울 수 있다
aws iam delete-access-key --user-name "$USER_NAME" --access-key-id "$KEY_ID"
aws iam delete-user --user-name "$USER_NAME"
echo "cleanup done: $USER_NAME"
