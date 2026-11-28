#!/usr/bin/env bash
set -euo pipefail

config_file="${1:?Pass the path to the Terraform lab output JSON}"
region=$(jq -er '.region' "$config_file")
cluster=$(jq -er '.cluster' "$config_file")
writer=$(jq -er '.writer' "$config_file")
source_group=$(jq -er '.source_subnet_group' "$config_file")
target_group=$(jq -er '.target_subnet_group' "$config_file")
target_sg=$(jq -er '.target_security_group' "$config_file")

read_cluster() {
  aws rds describe-db-clusters --region "$region" --db-cluster-identifier "$cluster" --output json
}

before=$(read_cluster)
jq -e --arg source "$source_group" '.DBClusters[0] | .Status=="available" and .DBSubnetGroup==$source' <<< "$before" >/dev/null
previous_endpoint=$(jq -er '.DBClusters[0].Endpoint' <<< "$before")
previous_id=$(jq -er '.DBClusters[0].DbClusterResourceId' <<< "$before")
timestamp() { date -u '+%Y-%m-%dT%H:%M:%SZ'; }

jq -nc --arg at "$(timestamp)" '{at:$at,event:"move_requested"}'
aws rds modify-db-cluster --region "$region" --db-cluster-identifier "$cluster" \
  --db-subnet-group-name "$target_group" --vpc-security-group-ids "$target_sg" --apply-immediately >/dev/null
jq -nc --arg at "$(timestamp)" '{at:$at,event:"api_accepted"}'

for attempt in $(seq 1 180); do
  result=$(read_cluster)
  writer_result=$(aws rds describe-db-instances --region "$region" --db-instance-identifier "$writer" --output json)
  sample=$(jq -c --arg at "$(timestamp)" --arg target "$target_group" --arg endpoint "$previous_endpoint" \
    --arg id "$previous_id" --arg sg "$target_sg" --argjson writer "$writer_result" '
    .DBClusters[0] as $cluster | $writer.DBInstances[0] as $writer |
    {at:$at,event:"rds_state",cluster:$cluster.Status,writer:$writer.DBInstanceStatus,
     cluster_at_target:($cluster.DBSubnetGroup==$target),
     writer_at_target:($writer.DBSubnetGroup.DBSubnetGroupName==$target),
     target_sg_active:any($cluster.VpcSecurityGroups[]; .VpcSecurityGroupId==$sg and .Status=="active"),
     same_endpoint:($cluster.Endpoint==$endpoint),same_resource:($cluster.DbClusterResourceId==$id)}
  ' <<< "$result")
  printf '%s\n' "$sample"
  if jq -e '.cluster=="available" and .writer=="available" and .cluster_at_target and .writer_at_target and .target_sg_active and .same_endpoint and .same_resource' <<< "$sample" >/dev/null; then
    jq -nc --arg at "$(timestamp)" '{at:$at,event:"move_complete"}'
    exit 0
  fi
  if jq -e '.cluster|test("failed|incompatible")' <<< "$sample" >/dev/null; then
    exit 1
  fi
  sleep 4
done
printf 'The cluster did not reach the requested destination in the observation window.\n' >&2
exit 1
