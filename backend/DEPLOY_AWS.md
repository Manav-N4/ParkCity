# Deploying the API to AWS

The API runs on Amazon ECS Express Mode (Fargate behind an Application Load
Balancer with HTTPS) in `ap-south-1` (Mumbai). Pushes to `main` that touch
`backend/` deploy automatically through `.github/workflows/deploy-api.yml`.

```
GitHub push ──> GitHub Actions ──(OIDC, no stored keys)──> AWS
                  build image ──> ECR (parkcity-api:<commit sha>)
                  deploy ───────> ECS Express service "parkcity-api"
                                    ├─ 1 Fargate task, 0.5 vCPU / 1 GB, port 3000
                                    ├─ ALB with HTTPS, health check /health
                                    └─ secrets from SSM Parameter Store /parkcity/backend/*
```

Everything below is one-time setup. Run the commands in **AWS CloudShell**
(the `>_` icon in the AWS console, region set to Mumbai). It already has the
AWS CLI and is signed in as you, so nothing needs installing locally.

CloudShell forgets variables when its session ends. If you come back later,
re-run the `export` lines from step 0 before continuing, or commands that use
`$ACCOUNT_ID` and `$AWS_REGION` will point at the wrong resources. Run
`export AWS_PAGER=""` too, so long output doesn't stop at a `:` prompt.

## 0. Account basics

- Classic accounts: sign up with the Paid plan (credits still apply), turn on
  MFA for the root user, then create an IAM user for day-to-day work.
- Accounts made through the newer "projects" sign-up (you sign in to the
  project as `AccountFullAccessRole`) have no root user: skip the IAM user and
  run everything below as that role. Their AWS-managed policies also need two
  changes in the management account first: add `ap-south-1` to the
  `RegionFloor` list in `AdvancedModeRegionRestrictionSecurityControlPolicy`,
  and raise the project spend limit so the `BudgetsSpendLimit*` policies come
  off (they block ECS, load balancers and ECR).
- Billing > Budgets: create a monthly cost budget with email alerts at $20
  and $50.

```bash
export AWS_REGION=ap-south-1
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
echo "$ACCOUNT_ID"
```

Keep this CloudShell tab open: later steps use `$ACCOUNT_ID`.

## 1. Image repository (ECR)

```bash
aws ecr create-repository \
  --repository-name parkcity-api \
  --image-tag-mutability IMMUTABLE \
  --image-scanning-configuration scanOnPush=true

# Keep the 20 newest images, delete older ones.
aws ecr put-lifecycle-policy --repository-name parkcity-api --lifecycle-policy-text '{
  "rules": [{
    "rulePriority": 1,
    "description": "Keep last 20 images",
    "selection": {"tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 20},
    "action": {"type": "expire"}
  }]
}'
```

## 2. Secrets (SSM Parameter Store)

Standard SecureString parameters are free. Each value is read with `read -s`
so it never lands in shell history. Use the same values Render has today.

```bash
put_secret() {
  read -rsp "$1: " value; echo
  aws ssm put-parameter --name "/parkcity/backend/$1" --type SecureString \
    --value "$value" --overwrite > /dev/null && echo "saved $1"
  unset value
}

put_secret SUPABASE_SERVICE_ROLE_KEY
put_secret GOOGLE_PLACES_API_KEY
put_secret RAZORPAY_KEY_ID
put_secret RAZORPAY_KEY_SECRET
put_secret RAZORPAY_WEBHOOK_SECRET
# Only if Street View photos are on (then set STREETVIEW_ENABLED=true in step 5):
put_secret STREETVIEW_API_KEY
put_secret STREETVIEW_URL_SIGNING_SECRET
```

To change a secret later, run `put_secret NAME` again, then re-run the
deploy workflow (running tasks only read secrets when they start).

## 3. Roles the service uses

```bash
# Task execution role: pulls the image, writes logs, reads the secrets.
aws iam create-role --role-name ecsTaskExecutionRole --assume-role-policy-document '{
  "Version": "2012-10-17",
  "Statement": [{"Effect": "Allow", "Principal": {"Service": "ecs-tasks.amazonaws.com"}, "Action": "sts:AssumeRole"}]
}'
aws iam attach-role-policy --role-name ecsTaskExecutionRole \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
aws iam put-role-policy --role-name ecsTaskExecutionRole --policy-name parkcity-read-secrets \
  --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": \"ssm:GetParameters\",
     \"Resource\": \"arn:aws:ssm:$AWS_REGION:$ACCOUNT_ID:parameter/parkcity/backend/*\"},
    {\"Effect\": \"Allow\", \"Action\": \"kms:Decrypt\", \"Resource\": \"*\",
     \"Condition\": {\"StringEquals\": {\"kms:ViaService\": \"ssm.$AWS_REGION.amazonaws.com\"}}}
  ]
}"

# Infrastructure role: lets Express Mode create the load balancer, scaling, etc.
aws iam create-role --role-name ecsInfrastructureRoleForExpressServices --assume-role-policy-document '{
  "Version": "2012-10-17",
  "Statement": [{"Effect": "Allow", "Principal": {"Service": "ecs.amazonaws.com"}, "Action": "sts:AssumeRole"}]
}'
aws iam attach-role-policy --role-name ecsInfrastructureRoleForExpressServices \
  --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSInfrastructureRoleforExpressGatewayServices

# ECS's own service-linked role. New accounts may not have it yet; an
# "already exists" error here is fine.
aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com
```

New roles can take a minute to work everywhere. If the first deploy says it
cannot assume one of these roles, wait a minute and re-run it.

## 4. Let GitHub Actions deploy (OIDC)

GitHub's token names the repository with numeric owner and repo IDs, in the
form `repo:<owner>@<owner id>/<repo>@<repo id>:environment:production`. The
trust policy must match it exactly, including case. For this repository:

```bash
export GITHUB_SUB="repo:Manav-N4@218185714/ParkCity@1339794828:environment:production"
```

To check the value for another repository, run a deploy, then read the
`userName` of the failed `AssumeRoleWithWebIdentity` event:
`aws cloudtrail lookup-events --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity --max-results 1`.

```bash
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com

# Only jobs in this repo's "production" environment can assume the role.
aws iam create-role --role-name parkcity-github-deploy --assume-role-policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Effect\": \"Allow\",
    \"Principal\": {\"Federated\": \"arn:aws:iam::$ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com\"},
    \"Action\": [\"sts:AssumeRoleWithWebIdentity\", \"sts:TagSession\"],
    \"Condition\": {
      \"StringEquals\": {
        \"token.actions.githubusercontent.com:aud\": \"sts.amazonaws.com\",
        \"token.actions.githubusercontent.com:sub\": \"$GITHUB_SUB\"
      }
    }
  }]
}"

aws iam put-role-policy --role-name parkcity-github-deploy --policy-name parkcity-deploy \
  --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    {\"Effect\": \"Allow\", \"Action\": \"ecr:GetAuthorizationToken\", \"Resource\": \"*\"},
    {\"Effect\": \"Allow\",
     \"Action\": [\"ecr:BatchCheckLayerAvailability\", \"ecr:GetDownloadUrlForLayer\", \"ecr:InitiateLayerUpload\", \"ecr:UploadLayerPart\",
                  \"ecr:CompleteLayerUpload\", \"ecr:PutImage\", \"ecr:BatchGetImage\", \"ecr:DescribeImages\"],
     \"Resource\": \"arn:aws:ecr:$AWS_REGION:$ACCOUNT_ID:repository/parkcity-api\"},
    {\"Effect\": \"Allow\",
     \"Action\": [\"ecs:CreateCluster\", \"ecs:RegisterTaskDefinition\", \"ecs:CreateExpressGatewayService\",
                  \"ecs:UpdateExpressGatewayService\", \"ecs:DescribeExpressGatewayService\", \"ecs:DescribeClusters\",
                  \"ecs:DescribeServices\", \"ecs:ListServiceDeployments\", \"ecs:DescribeServiceDeployments\",
                  \"ecs:TagResource\", \"ecs:UntagResource\"],
     \"Resource\": \"*\"},
    {\"Effect\": \"Allow\", \"Action\": \"iam:PassRole\",
     \"Resource\": [\"arn:aws:iam::$ACCOUNT_ID:role/ecsTaskExecutionRole\",
                    \"arn:aws:iam::$ACCOUNT_ID:role/ecsInfrastructureRoleForExpressServices\"]}
  ]
}"
```

## 5. GitHub settings

Repository > Settings > Environments > New environment > `production`.
Add these as **Environment variables** (not secrets, none of them are secret):

| Variable | Value |
|---|---|
| `AWS_REGION` | `ap-south-1` |
| `AWS_ACCOUNT_ID` | the 12-digit `$ACCOUNT_ID` |
| `SUPABASE_URL` | same as on Render |
| `PUBLIC_API_BASE_URL` | leave empty for the first deploy, then the API URL (step 6) |
| `PHOTO_DAILY_LIMIT` | optional, defaults to 1000 |
| `STREETVIEW_ENABLED` | `true` only if both Street View parameters exist |
| `DEMO_MODE` | `true` only if Render has it on |

Optional: under the environment, add yourself as a required reviewer so
every deploy waits for your approval.

## 6. First deploy

Actions > Deploy API to AWS > Run workflow. The first run creates the
service and the load balancer, which takes several minutes. The run summary
shows the endpoint, in the form `https://<service>.ecs.ap-south-1.on.aws`.

```bash
curl https://<endpoint>/health      # {"status":"ok"}
```

Then set `PUBLIC_API_BASE_URL` to that URL (or the custom domain once it
exists) and run the workflow again, so Street View photo links point at AWS.

Logs: CloudWatch > Log groups, or ECS > Clusters > default > parkcity-api > Logs.

## 7. Cutover from Render (later)

1. Point a custom domain (for example `api.<domain>`) at the service, with
   a certificate from ACM, so the app never hardcodes an AWS URL.
2. Change the API base URL in the app (`lib/api.ts`) and ship it with an EAS
   update.
3. Update the Razorpay webhook URL to `<new base>/razorpay-webhook`.
4. Keep Render running until traffic on Render drops to zero, then delete it.

## Notes

- The service is pinned to exactly one task (`min-task-count` and
  `max-task-count` are 1) because rate limits and the photo budget live in
  memory. Moving them to the database is what allows scaling out.
- Deploys are canary: the new version gets a share of traffic first and is
  rolled back automatically if its health check fails.
- Rough cost: about $45 to 50 a month (load balancer, one 0.5 vCPU task,
  public IPs, logs). It does not depend on user count.
