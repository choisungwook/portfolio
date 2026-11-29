#!/usr/bin/env bash
# 버킷 정책으로 GetObject를 모든 주체에 Deny한 뒤 GetObject를 시도한다.
# 실제 AWS는 명시적 Deny가 관리자 권한보다 우선하므로 AccessDenied여야 한다.
set -u

# 1. 테스트 버킷 생성
BUCKET="deny-policy-test-$(date +%s)"
REGION="${AWS_REGION:-us-west-2}"
aws s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration LocationConstraint="$REGION" >/dev/null

# 2. 읽어 볼 객체 업로드
echo hello | aws s3 cp - "s3://$BUCKET/hello.txt" >/dev/null

# 3. 모든 주체(Principal *)의 GetObject를 명시적으로 Deny하는 버킷 정책 적용
aws s3api put-bucket-policy --bucket "$BUCKET" --policy "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{\"Effect\": \"Deny\", \"Principal\": \"*\", \"Action\": \"s3:GetObject\", \"Resource\": \"arn:aws:s3:::$BUCKET/*\"}]
}"

# 4. Deny 정책이 붙은 뒤 GetObject 시도
echo "get-object after Deny policy:"
aws s3 cp "s3://$BUCKET/hello.txt" - 2>&1 | sed 's/^/  /'

# 5. 정리: Deny는 GetObject만 막으므로 정책, 객체, 버킷을 지울 수 있다
aws s3api delete-bucket-policy --bucket "$BUCKET"
aws s3 rm "s3://$BUCKET/hello.txt" >/dev/null
aws s3api delete-bucket --bucket "$BUCKET"
echo "cleanup done: $BUCKET"
