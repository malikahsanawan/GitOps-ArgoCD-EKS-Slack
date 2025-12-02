# GitOps Day 4 – ArgoCD + EKS + Slack

This repository contains a minimal Node.js service plus all the manifests you need to demonstrate a GitOps workflow:

`Git repo → ArgoCD (auto-sync) → AWS EKS → Slack notifications`

ArgoCD continuously watches this repo, deploys the Helm chart to your Kubernetes cluster, and announces sync events in Slack through the ArgoCD Notifications subsystem.

---

## 1. Simple Node.js Service

* Location: `src/index.js`
* Framework: Express
* Endpoints:
  * `GET /` – JSON payload with greeting and timestamp
  * `GET /healthz` – returns `200 ok` for Kubernetes probes
* Local run:

```bash
npm install
npm run dev      # nodemon
npm start        # plain node
```

---

## 2. Container Image

* `Dockerfile` uses a two-stage Node 20 Alpine build.
* Build and push (replace registry/org/tag):

```bash
docker build -t ghcr.io/<org>/demo-app:main .
docker push ghcr.io/<org>/demo-app:main
```

---

## 3. Helm & Kustomize Layout

```
helm/demo-app/                # Helm chart consumed by ArgoCD
  templates/deployment.yaml
  templates/service.yaml
kustomize/base/               # Base ArgoCD + namespace objects
kustomize/overlays/dev/       # Example overlay overriding Git refs
argocd/applications/          # ArgoCD Application CR (auto-sync on)
argocd/notifications/         # Slack webhook + trigger templates
```

Use Helm directly (optional):

```bash
helm upgrade --install demo-app ./helm/demo-app \
  --namespace demo-app --create-namespace \
  --set image.repository=ghcr.io/<org>/demo-app \
  --set image.tag=main
```

---

## 4. Spin Up Kubernetes

### Local cluster (for ArgoCD control plane)

```bash
kind create cluster --name argocd
kubectl cluster-info --context kind-argocd
```

### AWS EKS workload cluster

```bash
export AWS_PROFILE=<profile>
eksctl create cluster \
  --name demo-app \
  --region us-east-1 \
  --nodegroup-name demo-workers \
  --nodes 2 --nodes-min 2 --nodes-max 3 \
  --managed
```

Save the kubeconfig contexts (e.g., `kind-argocd` for local, `demo-app@eks` for EKS).

> **ECS note:** ArgoCD manages Kubernetes resources, so ECS support would require an additional abstraction layer (Crossplane, ACK, or GitHub Actions). Stick with EKS for pure ArgoCD flows.

---

## 5. Install ArgoCD Locally

```bash
kubectl --context kind-argocd create namespace argocd
kubectl --context kind-argocd apply -n argocd \
  -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml

kubectl --context kind-argocd port-forward -n argocd svc/argocd-server 8080:443
argocd admin initial-password -n argocd
argocd login localhost:8080 --username admin --password <pwd> --insecure
```

---

## 6. Register the EKS Cluster with ArgoCD

```bash
aws eks update-kubeconfig --name demo-app --region us-east-1
argocd cluster add demo-app@eks --name eks-demo
```

Verify with `argocd cluster list`.

---

## 7. Wire Up Slack Notifications

1. Create a Slack Incoming Webhook (preferably in a dedicated channel).
2. Populate the secret manifest with the webhook URL:

```bash
kubectl --context kind-argocd apply -n argocd \
  -f argocd/notifications/argocd-notifications-secret.yaml
kubectl --context kind-argocd apply -n argocd \
  -f argocd/notifications/argocd-notifications-cm.yaml
```

The sample files subscribe the `demo-app` ArgoCD Application to `on-sync-succeeded` and `on-sync-failed` triggers and send Slack attachments containing app metadata.

> Slack channel annotations live in `argocd/applications/demo-app.yaml`. Change `deployment-alerts` to your channel name.

---

## 8. Deploy GitOps Artifacts via Kustomize

* Point ArgoCD at this repository (`repoURL` inside `argocd/applications/demo-app.yaml`).
* If you prefer to bootstrap with kubectl:

```bash
kubectl --context kind-argocd apply -k kustomize/base
# or use overlays/dev to point ArgoCD at the dev branch
kubectl --context kind-argocd apply -k kustomize/overlays/dev
```

Auto-sync is already enabled (prune + self-heal), so the Helm chart in `helm/demo-app` will roll out to the `demo-app` namespace on your EKS cluster as soon as you push changes to the tracked branch.

---

## 9. Slack Verification

* Trigger a change (e.g., bump the image tag in `helm/demo-app/values.yaml` and push).
* ArgoCD detects the commit, syncs to EKS, and sends a message resembling:
  * `✅ demo-app synced to main (revision abcd123)` on success
  * `❌ demo-app sync failed` with failure context

If you do not receive notifications, double-check:

* `argocd-notifications-controller` logs inside the `argocd` namespace
* Slack webhook secret name and annotations on the Application CR

---

## 10. Day-2 Ops Checklist

* Enable RBAC + SSO in ArgoCD for production
* Configure image automation (ArgoCD Image Updater or Flux) for auto tag bumps
* Add horizontal pod autoscaler and PodDisruptionBudgets to the Helm chart
* Back up the ArgoCD Application manifests and Slack secrets via Git or Vault

---

## 11. Commands Reference

| Goal | Command |
| --- | --- |
| Build image | `docker build -t ghcr.io/<org>/demo-app:main .` |
| Run locally | `npm start` |
| Lint manifests | `kubectl kustomize kustomize/base` |
| Manual sync | `argocd app sync demo-app` |
| Check app health | `argocd app get demo-app` |

With these pieces in place you now have an end-to-end GitOps demo: commit code ➜ ArgoCD auto-syncs ➜ EKS updates pods ➜ Slack shows the deployment result. Iterate by editing the Helm values or Node.js code, pushing to Git, and watching ArgoCD + Slack for confirmation.

