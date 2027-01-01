
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "activity": {
                  Row: {
                    "actor_id": string | null,"card_assignee": string | null,"card_creator": string | null,"card_id": string | null,"client_id": string | null,"client_name": string | null,"created_at": string,"data": NonNullable<Json>,"id": number,"kind": string,"source": Database["public"]['Enums']["activity_source"] | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"card_assignee"?: string | null,"card_creator"?: string | null,"card_id"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"kind": string,"source"?: Database["public"]['Enums']["activity_source"] | null,"workspace_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"card_assignee"?: string | null,"card_creator"?: string | null,"card_id"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: never,"kind"?: string,"source"?: Database["public"]['Enums']["activity_source"] | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activity_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_card_assignee_fkey"
      columns: ["card_assignee"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_card_creator_fkey"
      columns: ["card_creator"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "activity_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"card_claims": {
                  Row: {
                    "card_id": string,"claimed_at": string,"client_id": string | null,"client_name": string | null,"expires_at": string,"id": string,"lease": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"claimed_at"?: string,"client_id"?: string | null,"client_name"?: string | null,"expires_at"?: string,"id"?: string,"lease"?: string,"user_id"?: string,"workspace_id": string
                  }
                  Update: {
                    "card_id"?: string,"claimed_at"?: string,"client_id"?: string | null,"client_name"?: string | null,"expires_at"?: string,"id"?: string,"lease"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_claims_card_id_fkey"
      columns: ["card_id"]
isOneToOne: true
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_claims_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_claims_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"card_dependencies": {
                  Row: {
                    "blocker_id": string,"card_id": string,"client_id": string | null,"client_name": string | null,"created_at": string,"created_by": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocker_id": string,"card_id": string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "blocker_id"?: string,"card_id"?: string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_dependencies_blocker_fkey"
      columns: ["workspace_id","blocker_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "card_dependencies_card_fkey"
      columns: ["workspace_id","card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "card_dependencies_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_dependencies_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"card_labels": {
                  Row: {
                    "card_id": string,"client_id": string | null,"client_name": string | null,"created_at": string,"created_by": string | null,"label_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"label_id": string,"workspace_id": string
                  }
                  Update: {
                    "card_id"?: string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"label_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_labels_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_labels_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_labels_label_id_fkey"
      columns: ["label_id"]
isOneToOne: false
      referencedRelation: "labels"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_labels_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"card_links": {
                  Row: {
                    "card_id": string,"client_id": string | null,"client_name": string | null,"created_at": string,"created_by": string | null,"id": string,"kind": Database["public"]['Enums']["link_kind"],"owner": string,"ref": string,"repo": string,"repo_id": number | null,"url": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["link_kind"],"owner": string,"ref": string,"repo": string,"repo_id"?: number | null,"url"?: never,"workspace_id": string
                  }
                  Update: {
                    "card_id"?: string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["link_kind"],"owner"?: string,"ref"?: string,"repo"?: string,"repo_id"?: number | null,"url"?: never,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_links_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_links_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_links_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"cards": {
                  Row: {
                    "archived_at": string | null,"assignee_id": string | null,"blocked_at": string | null,"blocked_reason": string | null,"column_id": string | null,"created_at": string,"created_by": string | null,"description": string,"due_on": string | null,"id": string,"milestone_id": string | null,"position": number,"priority": Database["public"]['Enums']["card_priority"],"title": string,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"assignee_id"?: string | null,"blocked_at"?: string | null,"blocked_reason"?: string | null,"column_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due_on"?: string | null,"id"?: string,"milestone_id"?: string | null,"position"?: number,"priority"?: Database["public"]['Enums']["card_priority"],"title": string,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"assignee_id"?: string | null,"blocked_at"?: string | null,"blocked_reason"?: string | null,"column_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"due_on"?: string | null,"id"?: string,"milestone_id"?: string | null,"position"?: number,"priority"?: Database["public"]['Enums']["card_priority"],"title"?: string,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cards_assignee_id_fkey"
      columns: ["assignee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cards_column_id_fkey"
      columns: ["column_id"]
isOneToOne: false
      referencedRelation: "columns"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cards_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cards_milestone_id_fkey"
      columns: ["workspace_id","milestone_id"]
isOneToOne: false
      referencedRelation: "milestone_progress"
      referencedColumns: ["workspace_id","milestone_id"]
    },{
      foreignKeyName: "cards_milestone_id_fkey"
      columns: ["workspace_id","milestone_id"]
isOneToOne: false
      referencedRelation: "milestones"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "cards_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_items": {
                  Row: {
                    "body": string,"card_id": string,"client_id": string | null,"client_name": string | null,"created_at": string,"created_by": string | null,"done_at": string | null,"evidence_note": string | null,"evidence_url": string | null,"id": string,"kind": Database["public"]['Enums']["checklist_kind"],"position": number,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"card_id": string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"done_at"?: string | null,"evidence_note"?: string | null,"evidence_url"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["checklist_kind"],"position": number,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "body"?: string,"card_id"?: string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"done_at"?: string | null,"evidence_note"?: string | null,"evidence_url"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["checklist_kind"],"position"?: number,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklist_items_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_items_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"claim_usage": {
                  Row: {
                    "card_id": string,"claim_id": string,"client_id": string | null,"ended_at": string | null,"first_reported_at": string | null,"last_reported_at": string | null,"started_at": string,"user_id": string | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"claim_id": string,"client_id"?: string | null,"ended_at"?: string | null,"first_reported_at"?: string | null,"last_reported_at"?: string | null,"started_at": string,"user_id"?: string | null,"workspace_id": string
                  }
                  Update: {
                    "card_id"?: string,"claim_id"?: string,"client_id"?: string | null,"ended_at"?: string | null,"first_reported_at"?: string | null,"last_reported_at"?: string | null,"started_at"?: string,"user_id"?: string | null,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "claim_usage_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "claim_usage_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "claim_usage_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"claim_usage_models": {
                  Row: {
                    "cache_read": number,"cache_write_1h": number,"cache_write_5m": number,"claim_id": string,"input": number,"model": string,"output": number
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_read": number,"cache_write_1h": number,"cache_write_5m": number,"claim_id": string,"input": number,"model": string,"output": number
                  }
                  Update: {
                    "cache_read"?: number,"cache_write_1h"?: number,"cache_write_5m"?: number,"claim_id"?: string,"input"?: number,"model"?: string,"output"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "claim_usage_models_claim_id_fkey"
      columns: ["claim_id"]
isOneToOne: false
      referencedRelation: "claim_usage"
      referencedColumns: ["claim_id"]
    }
                  ]
                },"client_use": {
                  Row: {
                    "client_id": string,"last_used_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id": string,"last_used_at"?: string,"user_id": string
                  }
                  Update: {
                    "client_id"?: string,"last_used_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_use_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"columns": {
                  Row: {
                    "created_by": string | null,"done": boolean,"id": string,"name": string,"position": number,"ready": boolean,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_by"?: string | null,"done"?: boolean,"id"?: string,"name": string,"position": number,"ready"?: boolean,"workspace_id": string
                  }
                  Update: {
                    "created_by"?: string | null,"done"?: boolean,"id"?: string,"name"?: string,"position"?: number,"ready"?: boolean,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "columns_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "columns_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"comments": {
                  Row: {
                    "author_id": string | null,"body": string,"card_id": string,"client_id": string | null,"client_name": string | null,"created_at": string,"data": NonNullable<Json>,"id": string,"kind": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"card_id": string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"kind"?: string,"workspace_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"card_id"?: string,"client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"data"?: NonNullable<Json>,"id"?: string,"kind"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "comments_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "comments_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"github_card_signals": {
                  Row: {
                    "card_id": string,"created_at": string,"id": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "card_id": string,"created_at"?: string,"id"?: never,"workspace_id": string
                  }
                  Update: {
                    "card_id"?: string,"created_at"?: string,"id"?: never,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "github_card_signals_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "github_card_signals_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"github_deliveries": {
                  Row: {
                    "delivery": string,"event": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "delivery": string,"event": string,"received_at"?: string
                  }
                  Update: {
                    "delivery"?: string,"event"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"github_installation_repos": {
                  Row: {
                    "installation_id": number,"owner": string,"repo": string,"repo_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "installation_id": number,"owner": string,"repo": string,"repo_id": number
                  }
                  Update: {
                    "installation_id"?: number,"owner"?: string,"repo"?: string,"repo_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "github_installation_repos_installation_id_fkey"
      columns: ["installation_id"]
isOneToOne: false
      referencedRelation: "github_installations"
      referencedColumns: ["id"]
    }
                  ]
                },"github_installations": {
                  Row: {
                    "account_login": string,"account_type": string,"created_at": string,"id": number,"suspended_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_login": string,"account_type": string,"created_at"?: string,"id": number,"suspended_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "account_login"?: string,"account_type"?: string,"created_at"?: string,"id"?: number,"suspended_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"github_pr_status": {
                  Row: {
                    "checks": Database["public"]['Enums']["checks_state"] | null,"checks_failed": number,"checks_observed_at": string | null,"checks_passed": number,"checks_running": number,"checks_sha": string | null,"fetched_at": string,"head_sha": string,"number": number,"pr_updated_at": string,"repo_id": number,"state": Database["public"]['Enums']["pr_state"]
                  }
                  ComputedFields: never
                  Insert: {
                    "checks"?: Database["public"]['Enums']["checks_state"] | null,"checks_failed"?: number,"checks_observed_at"?: string | null,"checks_passed"?: number,"checks_running"?: number,"checks_sha"?: string | null,"fetched_at"?: string,"head_sha": string,"number": number,"pr_updated_at": string,"repo_id": number,"state": Database["public"]['Enums']["pr_state"]
                  }
                  Update: {
                    "checks"?: Database["public"]['Enums']["checks_state"] | null,"checks_failed"?: number,"checks_observed_at"?: string | null,"checks_passed"?: number,"checks_running"?: number,"checks_sha"?: string | null,"fetched_at"?: string,"head_sha"?: string,"number"?: number,"pr_updated_at"?: string,"repo_id"?: number,"state"?: Database["public"]['Enums']["pr_state"]
                  }
                  Relationships: [
                    
                  ]
                },"grant_audit": {
                  Row: {
                    "account_action": Database["public"]['Enums']["account_action"] | null,"actions": (Database["public"]['Enums']["grant_action"])[],"client_id": string,"client_name": string,"created_at": string,"id": number,"kind": string,"previous": (Database["public"]['Enums']["grant_action"])[],"user_id": string,"workspace_id": string | null,"workspace_name": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_action"?: Database["public"]['Enums']["account_action"] | null,"actions"?: (Database["public"]['Enums']["grant_action"])[],"client_id": string,"client_name": string,"created_at"?: string,"id"?: never,"kind": string,"previous"?: (Database["public"]['Enums']["grant_action"])[],"user_id": string,"workspace_id"?: string | null,"workspace_name"?: string | null
                  }
                  Update: {
                    "account_action"?: Database["public"]['Enums']["account_action"] | null,"actions"?: (Database["public"]['Enums']["grant_action"])[],"client_id"?: string,"client_name"?: string,"created_at"?: string,"id"?: never,"kind"?: string,"previous"?: (Database["public"]['Enums']["grant_action"])[],"user_id"?: string,"workspace_id"?: string | null,"workspace_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "grant_audit_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "grant_audit_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"labels": {
                  Row: {
                    "client_id": string | null,"client_name": string | null,"color": Database["public"]['Enums']["label_color"],"created_at": string,"created_by": string | null,"id": string,"name": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"client_name"?: string | null,"color"?: Database["public"]['Enums']["label_color"],"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"workspace_id": string
                  }
                  Update: {
                    "client_id"?: string | null,"client_name"?: string | null,"color"?: Database["public"]['Enums']["label_color"],"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "labels_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "labels_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_account_grants": {
                  Row: {
                    "action": Database["public"]['Enums']["account_action"],"client_id": string,"client_name": string,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": Database["public"]['Enums']["account_action"],"client_id": string,"client_name": string,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["account_action"],"client_id"?: string,"client_name"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_account_grants_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_grants": {
                  Row: {
                    "actions": (Database["public"]['Enums']["grant_action"])[],"client_id": string,"client_name": string,"created_at": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actions": (Database["public"]['Enums']["grant_action"])[],"client_id": string,"client_name": string,"created_at"?: string,"user_id"?: string,"workspace_id": string
                  }
                  Update: {
                    "actions"?: (Database["public"]['Enums']["grant_action"])[],"client_id"?: string,"client_name"?: string,"created_at"?: string,"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mcp_grants_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "mcp_grants_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"role": Database["public"]['Enums']["member_role"],"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"role"?: Database["public"]['Enums']["member_role"],"user_id"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "memberships_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"milestones": {
                  Row: {
                    "client_id": string | null,"client_name": string | null,"closed_at": string | null,"created_at": string,"created_by": string | null,"due_on": string | null,"id": string,"name": string,"position": number,"updated_at": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"client_name"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_on"?: string | null,"id"?: string,"name": string,"position": number,"updated_at"?: string,"workspace_id": string
                  }
                  Update: {
                    "client_id"?: string | null,"client_name"?: string | null,"closed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"due_on"?: string | null,"id"?: string,"name"?: string,"position"?: number,"updated_at"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestones_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestones_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_marks": {
                  Row: {
                    "read_up_to": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "read_up_to"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "read_up_to"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_marks_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_reads": {
                  Row: {
                    "activity_id": number,"created_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_id": number,"created_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "activity_id"?: number,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notification_reads_activity_id_fkey"
      columns: ["activity_id"]
isOneToOne: false
      referencedRelation: "activity"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notification_reads_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"display_name": string,"id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name": string,"id": string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string,"id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"workspace_github_installations": {
                  Row: {
                    "created_at": string,"installation_id": number,"linked_by": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"installation_id": number,"linked_by": string,"workspace_id": string
                  }
                  Update: {
                    "created_at"?: string,"installation_id"?: number,"linked_by"?: string,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_github_installations_installation_id_fkey"
      columns: ["installation_id"]
isOneToOne: false
      referencedRelation: "github_installations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_github_installations_linked_by_fkey"
      columns: ["linked_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "workspace_github_installations_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"workspace_github_repos": {
                  Row: {
                    "installation_id": number,"repo_id": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "installation_id": number,"repo_id": number,"workspace_id": string
                  }
                  Update: {
                    "installation_id"?: number,"repo_id"?: number,"workspace_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspace_github_repos_workspace_id_installation_id_fkey"
      columns: ["workspace_id","installation_id"]
isOneToOne: false
      referencedRelation: "workspace_github_installations"
      referencedColumns: ["workspace_id","installation_id"]
    }
                  ]
                },"workspaces": {
                  Row: {
                    "client_id": string | null,"client_name": string | null,"created_at": string,"created_by": string | null,"id": string,"name": string,"repository": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name": string,"repository"?: string | null
                  }
                  Update: {
                    "client_id"?: string | null,"client_name"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"name"?: string,"repository"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "workspaces_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "card_dependency_state": {
                  Row: {
                    "blocker_archived_at": string | null,"blocker_id": string,"blocker_title": string,"card_archived_at": string | null,"card_id": string,"card_title": string,"client_name": string | null,"created_at": string,"created_by": string | null,"open": boolean | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "card_dependencies_blocker_fkey"
      columns: ["workspace_id","blocker_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "card_dependencies_card_fkey"
      columns: ["workspace_id","card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["workspace_id","id"]
    },{
      foreignKeyName: "card_dependencies_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_dependencies_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"card_link_status": {
                  Row: {
                    "card_archived": boolean | null,"card_id": string,"checks": Database["public"]['Enums']["checks_state"] | null,"checks_failed": number | null,"checks_passed": number | null,"checks_running": number | null,"covered": boolean | null,"fetched_at": string | null,"link_id": string,"state": Database["public"]['Enums']["pr_state"] | null,"workspace_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "card_links_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_links_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_progress": {
                  Row: {
                    "card_id": string,"criteria_met": number,"criteria_total": number,"done": number,"total": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "checklist_items_card_id_fkey"
      columns: ["card_id"]
isOneToOne: false
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_items_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"live_claims": {
                  Row: {
                    "card_id": string,"claimed_at": string,"client_id": string | null,"client_name": string | null,"expires_at": string,"id": string,"lease": string,"user_id": string,"workspace_id": string
                  }
                  ComputedFields: never
                  Insert: {
                           "card_id"?: string | null,"claimed_at"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"expires_at"?: string | null,"id"?: string | null,"lease"?: string | null,"user_id"?: string | null,"workspace_id"?: string | null
                         }
                        Update: {
                           "card_id"?: string | null,"claimed_at"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"expires_at"?: string | null,"id"?: string | null,"lease"?: string | null,"user_id"?: string | null,"workspace_id"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "card_claims_card_id_fkey"
      columns: ["card_id"]
isOneToOne: true
      referencedRelation: "cards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_claims_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_claims_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                },"milestone_progress": {
                  Row: {
                    "done": number,"milestone_id": string,"total": number,"workspace_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "milestones_workspace_id_fkey"
      columns: ["workspace_id"]
isOneToOne: false
      referencedRelation: "workspaces"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "add_card_link":
{ Args: { "card": string,"kind": Database["public"]['Enums']["link_kind"],"owner": string,"ref": string,"repo": string }; Returns: {
              "card_id": string,
"client_id": string | null,
"client_name": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"kind": Database["public"]['Enums']["link_kind"],
"owner": string,
"ref": string,
"repo": string,
"repo_id": number | null,
"url": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_links"
        isOneToOne: false
        isSetofReturn: true
      } },
"add_checklist_item":
{ Args: { "after"?: string,"body": string,"card": string,"id"?: string,"kind"?: Database["public"]['Enums']["checklist_kind"] }; Returns: {
              "body": string,
"card_id": string,
"client_id": string | null,
"client_name": string | null,
"created_at": string,
"created_by": string | null,
"done_at": string | null,
"evidence_note": string | null,
"evidence_url": string | null,
"id": string,
"kind": Database["public"]['Enums']["checklist_kind"],
"position": number,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "checklist_items"
        isOneToOne: false
        isSetofReturn: true
      } },
"add_comment":
{ Args: { "body": string,"card": string,"data"?: Json,"id"?: string,"kind"?: string }; Returns: {
              "author_id": string | null,
"body": string,
"card_id": string,
"client_id": string | null,
"client_name": string | null,
"created_at": string,
"data": NonNullable<Json>,
"id": string,
"kind": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "comments"
        isOneToOne: false
        isSetofReturn: true
      } },
"cancel_github_link":
{ Args: { "nonce": string }; Returns: undefined
                           },
"card_costs":
{ Args: { "ws": string }; Returns: Json
                           },
"claim_card":
{ Args: { "card": string,"minutes"?: number }; Returns: {
              "card_id": string,
"claimed_at": string,
"client_id": string | null,
"client_name": string | null,
"expires_at": string,
"id": string,
"lease": string,
"user_id": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_claims"
        isOneToOne: false
        isSetofReturn: true
      } },
"claim_takes_usage":
{ Args: { "claim": string }; Returns: boolean
                           },
"connected_clients":
{ Args: Record<PropertyKey, never>; Returns: {
              "client_id": string,"connected_at": string,"last_used_at": string,"redirect_uris": string
            }[]
                           },
"convert_labels_to_milestones":
{ Args: { "delete_labels"?: boolean,"labels": (string)[],"ws": string }; Returns: {
              "client_id": string | null,
"client_name": string | null,
"closed_at": string | null,
"created_at": string,
"created_by": string | null,
"due_on": string | null,
"id": string,
"name": string,
"position": number,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "milestones"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_card":
{ Args: { "assignee"?: string,"blocked"?: boolean,"blocked_reason"?: string,"checklist"?: (string)[],"col"?: string,"criteria"?: (string)[],"description"?: string,"due_on"?: string,"id"?: string,"labels"?: (string)[],"milestone"?: string,"priority"?: Database["public"]['Enums']["card_priority"],"title": string,"ws": string }; Returns: {
              "archived_at": string | null,
"assignee_id": string | null,
"blocked_at": string | null,
"blocked_reason": string | null,
"column_id": string | null,
"created_at": string,
"created_by": string | null,
"description": string,
"due_on": string | null,
"id": string,
"milestone_id": string | null,
"position": number,
"priority": Database["public"]['Enums']["card_priority"],
"title": string,
"updated_at": string,
"workspace_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "cards"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_column":
{ Args: { "after"?: string,"id"?: string,"name": string,"ws": string }; Returns: {
              "created_by": string | null,
"done": boolean,
"id": string,
"name": string,
"position": number,
"ready": boolean,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "columns"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_label":
{ Args: { "color": Database["public"]['Enums']["label_color"],"id"?: string,"name": string,"ws": string }; Returns: {
              "client_id": string | null,
"client_name": string | null,
"color": Database["public"]['Enums']["label_color"],
"created_at": string,
"created_by": string | null,
"id": string,
"name": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "labels"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_milestone":
{ Args: { "after"?: string,"due_on"?: string,"id"?: string,"name": string,"ws": string }; Returns: {
              "client_id": string | null,
"client_name": string | null,
"closed_at": string | null,
"created_at": string,
"created_by": string | null,
"due_on": string | null,
"id": string,
"name": string,
"position": number,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "milestones"
        isOneToOne: false
        isSetofReturn: true
      } },
"create_workspace":
{ Args: { "id"?: string,"name": string,"repository"?: string }; Returns: {
              "client_id": string | null,
"client_name": string | null,
"created_at": string,
"created_by": string | null,
"id": string,
"name": string,
"repository": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "workspaces"
        isOneToOne: false
        isSetofReturn: true
      } },
"delete_my_account":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"delete_my_usage":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"edit_client_grants":
{ Args: { "account"?: (Database["public"]['Enums']["account_action"])[],"client": string,"grants": Json }; Returns: undefined
                           },
"export_my_data":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"github_checks":
{ Args: { "failed": number,"head_sha": string,"installation": number,"observed_at": string,"passed": number,"repo_id": number,"running": number,"secret": string }; Returns: number
                           },
"github_done":
{ Args: { "delivery": string,"event": string,"secret": string }; Returns: undefined
                           },
"github_installation":
{ Args: { "account": string,"account_type": string,"action": string,"installation": number,"repos"?: Json,"secret": string }; Returns: undefined
                           },
"github_link_choices":
{ Args: { "nonce": string }; Returns: {
              "account": string,"account_type": string,"installation_id": number,"linked": boolean,"others": number,"repos": Json
            }[]
                           },
"github_links_to_refresh":
{ Args: { "card"?: string,"ws"?: string }; Returns: {
              "fetched_at": string,"installation_id": number,"number": number,"owner": string,"repo": string,"repo_id": number
            }[]
                           },
"github_name_resolved":
{ Args: { "owner": string,"repo": string,"repo_id": number,"secret": string,"ws": string }; Returns: number
                           },
"github_names_to_resolve":
{ Args: { "card"?: string,"ws"?: string }; Returns: {
              "installation_id": number,"owner": string,"repo": string,"repo_ids": (number)[],"workspace_id": string
            }[]
                           },
"github_pr_gone":
{ Args: { "installation": number,"number": number,"repo_id": number,"secret": string }; Returns: undefined
                           },
"github_pr_status":
{ Args: { "head_sha": string,"installation": number,"number": number,"owner": string,"pr_updated_at": string,"repo": string,"repo_id": number,"secret": string,"state": Database["public"]['Enums']["pr_state"] }; Returns: boolean
                           },
"github_seen":
{ Args: { "delivery": string,"secret": string }; Returns: boolean
                           },
"github_verified":
{ Args: { "installations": Json,"nonce": string,"secret": string }; Returns: string
                           },
"github_wants_checks":
{ Args: { "head_sha": string,"installation": number,"repo_id": number,"secret": string }; Returns: boolean
                           },
"link_github_repositories":
{ Args: { "installation": number,"nonce": string,"repos": (number)[] }; Returns: number
                           },
"list_notifications":
{ Args: { "before"?: number,"lim"?: number }; Returns: {
              "actor_avatar": string,"actor_id": string,"actor_name": string,"card_id": string,"card_title": string,"client_id": string,"client_name": string,"column_name": string,"created_at": string,"data": Json,"id": number,"kind": string,"unread": boolean,"workspace_id": string,"workspace_name": string
            }[]
                           },
"move_card_between":
{ Args: { "above"?: string,"below"?: string,"force"?: boolean,"moved": string,"target": string }; Returns: {
              "archived_at": string | null,
"assignee_id": string | null,
"blocked_at": string | null,
"blocked_reason": string | null,
"column_id": string | null,
"created_at": string,
"created_by": string | null,
"description": string,
"due_on": string | null,
"id": string,
"milestone_id": string | null,
"position": number,
"priority": Database["public"]['Enums']["card_priority"],
"title": string,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "cards"
        isOneToOne: false
        isSetofReturn: true
      } },
"move_checklist_item_between":
{ Args: { "above"?: string,"below"?: string,"moved": string }; Returns: {
              "body": string,
"card_id": string,
"client_id": string | null,
"client_name": string | null,
"created_at": string,
"created_by": string | null,
"done_at": string | null,
"evidence_note": string | null,
"evidence_url": string | null,
"id": string,
"kind": Database["public"]['Enums']["checklist_kind"],
"position": number,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "checklist_items"
        isOneToOne: false
        isSetofReturn: true
      } },
"move_column_between":
{ Args: { "above"?: string,"below"?: string,"moved": string }; Returns: {
              "created_by": string | null,
"done": boolean,
"id": string,
"name": string,
"position": number,
"ready": boolean,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "columns"
        isOneToOne: false
        isSetofReturn: true
      } },
"move_milestone_between":
{ Args: { "above"?: string,"below"?: string,"moved": string }; Returns: {
              "client_id": string | null,
"client_name": string | null,
"closed_at": string | null,
"created_at": string,
"created_by": string | null,
"due_on": string | null,
"id": string,
"name": string,
"position": number,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "milestones"
        isOneToOne: false
        isSetofReturn: true
      } },
"my_measured_cards":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"next_card":
{ Args: { "col"?: string,"label"?: string,"milestone"?: string,"mine"?: boolean,"minutes"?: number,"ws": string }; Returns: {
              "card_id": string,"claim_id": string,"column_id": string,"column_rule": string,"expires_at": string
            }[]
                           },
"read_all_notifications":
{ Args: { "up_to": number }; Returns: undefined
                           },
"read_card_notifications":
{ Args: { "card": string }; Returns: undefined
                           },
"read_notifications":
{ Args: { "items": (number)[] }; Returns: undefined
                           },
"release_claim":
{ Args: { "card": string,"claim"?: string }; Returns: {
              "card_id": string,
"claimed_at": string,
"client_id": string | null,
"client_name": string | null,
"expires_at": string,
"id": string,
"lease": string,
"user_id": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_claims"
        isOneToOne: false
        isSetofReturn: true
      } },
"renew_claim":
{ Args: { "card": string,"claim": string,"minutes"?: number }; Returns: {
              "card_id": string,
"claimed_at": string,
"client_id": string | null,
"client_name": string | null,
"expires_at": string,
"id": string,
"lease": string,
"user_id": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_claims"
        isOneToOne: false
        isSetofReturn: true
      } },
"report_usage":
{ Args: { "claim": string,"closing"?: boolean,"usage": Json }; Returns: Json
                           },
"revoke_client_grants":
{ Args: { "client": string }; Returns: undefined
                           },
"set_card_labels":
{ Args: { "add"?: (string)[],"card": string,"remove"?: (string)[] }; Returns: {
              "card_id": string,
"client_id": string | null,
"client_name": string | null,
"created_at": string,
"created_by": string | null,
"label_id": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_labels"
        isOneToOne: false
        isSetofReturn: true
      } },
"set_client_grants":
{ Args: { "account"?: (Database["public"]['Enums']["account_action"])[],"actions": (Database["public"]['Enums']["grant_action"])[],"client": string,"client_name": string,"workspaces": (string)[] }; Returns: undefined
                           },
"set_done_column":
{ Args: { "target"?: string,"ws": string }; Returns: {
              "created_by": string | null,
"done": boolean,
"id": string,
"name": string,
"position": number,
"ready": boolean,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "columns"
        isOneToOne: false
        isSetofReturn: true
      } },
"set_ready_column":
{ Args: { "target"?: string,"ws": string }; Returns: {
              "created_by": string | null,
"done": boolean,
"id": string,
"name": string,
"position": number,
"ready": boolean,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "columns"
        isOneToOne: false
        isSetofReturn: true
      } },
"start_github_link":
{ Args: { "ws": string }; Returns: string
                           },
"take_over_claim":
{ Args: { "card": string,"minutes"?: number }; Returns: {
              "card_id": string,
"claimed_at": string,
"client_id": string | null,
"client_name": string | null,
"expires_at": string,
"id": string,
"lease": string,
"user_id": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "card_claims"
        isOneToOne: false
        isSetofReturn: true
      } },
"touch_client":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"unlink_github_installation":
{ Args: { "installation": number,"ws": string }; Returns: undefined
                           },
"unread_notification_count":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"update_card":
{ Args: { "add_labels"?: (string)[],"card": string,"criteria"?: (string)[],"fields"?: Json,"remove_labels"?: (string)[] }; Returns: {
              "archived_at": string | null,
"assignee_id": string | null,
"blocked_at": string | null,
"blocked_reason": string | null,
"column_id": string | null,
"created_at": string,
"created_by": string | null,
"description": string,
"due_on": string | null,
"id": string,
"milestone_id": string | null,
"position": number,
"priority": Database["public"]['Enums']["card_priority"],
"title": string,
"updated_at": string,
"workspace_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "cards"
        isOneToOne: false
        isSetofReturn: true
      } }
          }
          Enums: {
            "account_action": "create_workspaces","activity_source": "github","card_priority": "none"|"low"|"medium"|"high"|"urgent","checklist_kind": "task"|"criterion","checks_state": "passing"|"failing"|"running"|"none","grant_action": "read"|"create"|"comment"|"manage_cards"|"manage_board"|"claim"|"report_usage"|"manage_workspace","label_color": "gray"|"red"|"orange"|"yellow"|"green"|"blue"|"purple"|"pink","link_kind": "issue"|"pr"|"branch"|"commit","member_role": "owner"|"member","pr_state": "open"|"draft"|"merged"|"closed"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_action": ["create_workspaces"],"activity_source": ["github"],"card_priority": ["none", "low", "medium", "high", "urgent"],"checklist_kind": ["task", "criterion"],"checks_state": ["passing", "failing", "running", "none"],"grant_action": ["read", "create", "comment", "manage_cards", "manage_board", "claim", "report_usage", "manage_workspace"],"label_color": ["gray", "red", "orange", "yellow", "green", "blue", "purple", "pink"],"link_kind": ["issue", "pr", "branch", "commit"],"member_role": ["owner", "member"],"pr_state": ["open", "draft", "merged", "closed"]
          }
        }
} as const
