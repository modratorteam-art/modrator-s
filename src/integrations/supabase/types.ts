export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      ai_accounts: {
        Row: {
          balance_egp: number
          held_egp: number
          support_percent: number
          total_charged_egp: number
          total_deposits_egp: number
          total_support_egp: number
          trial_tokens_granted: number
          trial_tokens_held: number
          trial_tokens_remaining: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          balance_egp?: number
          held_egp?: number
          support_percent?: number
          total_charged_egp?: number
          total_deposits_egp?: number
          total_support_egp?: number
          trial_tokens_granted?: number
          trial_tokens_held?: number
          trial_tokens_remaining?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          balance_egp?: number
          held_egp?: number
          support_percent?: number
          total_charged_egp?: number
          total_deposits_egp?: number
          total_support_egp?: number
          trial_tokens_granted?: number
          trial_tokens_held?: number
          trial_tokens_remaining?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_accounts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_holds: {
        Row: {
          closed_at: string | null
          created_at: string
          expires_at: string
          failure_reason: string | null
          funding: string
          held_egp: number
          held_tokens: number
          id: string
          idempotency_key: string
          input_rate_egp_per_m: number | null
          input_usd_per_m: number | null
          margin_percent: number | null
          model: string
          operation: string
          output_rate_egp_per_m: number | null
          output_usd_per_m: number | null
          price_source: string
          provider: string
          rate_id: string | null
          reference: string | null
          status: string
          support_percent: number
          system: Database["public"]["Enums"]["business_system"] | null
          usd_to_egp: number | null
          workspace_id: string
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          expires_at?: string
          failure_reason?: string | null
          funding: string
          held_egp?: number
          held_tokens?: number
          id?: string
          idempotency_key: string
          input_rate_egp_per_m?: number | null
          input_usd_per_m?: number | null
          margin_percent?: number | null
          model: string
          operation: string
          output_rate_egp_per_m?: number | null
          output_usd_per_m?: number | null
          price_source: string
          provider: string
          rate_id?: string | null
          reference?: string | null
          status?: string
          support_percent?: number
          system?: Database["public"]["Enums"]["business_system"] | null
          usd_to_egp?: number | null
          workspace_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          expires_at?: string
          failure_reason?: string | null
          funding?: string
          held_egp?: number
          held_tokens?: number
          id?: string
          idempotency_key?: string
          input_rate_egp_per_m?: number | null
          input_usd_per_m?: number | null
          margin_percent?: number | null
          model?: string
          operation?: string
          output_rate_egp_per_m?: number | null
          output_usd_per_m?: number | null
          price_source?: string
          provider?: string
          rate_id?: string | null
          reference?: string | null
          status?: string
          support_percent?: number
          system?: Database["public"]["Enums"]["business_system"] | null
          usd_to_egp?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_holds_rate_id_fkey"
            columns: ["rate_id"]
            isOneToOne: false
            referencedRelation: "ai_model_rates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_holds_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_ledger: {
        Row: {
          actor_id: string | null
          amount_egp: number
          balance_after: number
          created_at: string
          currency: string
          description: string | null
          id: string
          idempotency_key: string
          kind: string
          reference: string | null
          source: string
          workspace_id: string
        }
        Insert: {
          actor_id?: string | null
          amount_egp: number
          balance_after: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          idempotency_key: string
          kind: string
          reference?: string | null
          source: string
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          amount_egp?: number
          balance_after?: number
          created_at?: string
          currency?: string
          description?: string | null
          id?: string
          idempotency_key?: string
          kind?: string
          reference?: string | null
          source?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_ledger_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_model_rates: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          effective_to: string | null
          id: string
          input_usd_per_m: number
          model: string
          note: string | null
          output_usd_per_m: number
          price_source: string
          provider: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          input_usd_per_m: number
          model: string
          note?: string | null
          output_usd_per_m: number
          price_source: string
          provider: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          effective_to?: string | null
          id?: string
          input_usd_per_m?: number
          model?: string
          note?: string | null
          output_usd_per_m?: number
          price_source?: string
          provider?: string
        }
        Relationships: []
      }
      ai_provider_sync_runs: {
        Row: {
          details: Json
          error: string | null
          finished_at: string | null
          id: string
          period_end: string | null
          period_start: string | null
          started_at: string
          status: string
          trigger: string
        }
        Insert: {
          details?: Json
          error?: string | null
          finished_at?: string | null
          id?: string
          period_end?: string | null
          period_start?: string | null
          started_at?: string
          status: string
          trigger: string
        }
        Update: {
          details?: Json
          error?: string | null
          finished_at?: string | null
          id?: string
          period_end?: string | null
          period_start?: string | null
          started_at?: string
          status?: string
          trigger?: string
        }
        Relationships: []
      }
      ai_usage_charges: {
        Row: {
          balance_after: number | null
          created_at: string
          estimated_cost_usd: number | null
          failure_reason: string | null
          funding: string
          gross_charge_egp: number
          hold_id: string
          id: string
          input_rate_egp_per_m: number | null
          input_tokens: number | null
          ledger_id: string | null
          margin_percent: number | null
          model: string
          operation: string
          output_rate_egp_per_m: number | null
          output_tokens: number | null
          price_source: string
          provider: string
          provider_cost_usd: number | null
          rady_ads_support_egp: number
          status: string
          support_percent: number
          system: Database["public"]["Enums"]["business_system"] | null
          trial_tokens_used: number
          uncollected_egp: number
          usd_to_egp: number | null
          user_charge_egp: number
          workspace_id: string
        }
        Insert: {
          balance_after?: number | null
          created_at?: string
          estimated_cost_usd?: number | null
          failure_reason?: string | null
          funding: string
          gross_charge_egp?: number
          hold_id: string
          id?: string
          input_rate_egp_per_m?: number | null
          input_tokens?: number | null
          ledger_id?: string | null
          margin_percent?: number | null
          model: string
          operation: string
          output_rate_egp_per_m?: number | null
          output_tokens?: number | null
          price_source: string
          provider: string
          provider_cost_usd?: number | null
          rady_ads_support_egp?: number
          status: string
          support_percent?: number
          system?: Database["public"]["Enums"]["business_system"] | null
          trial_tokens_used?: number
          uncollected_egp?: number
          usd_to_egp?: number | null
          user_charge_egp?: number
          workspace_id: string
        }
        Update: {
          balance_after?: number | null
          created_at?: string
          estimated_cost_usd?: number | null
          failure_reason?: string | null
          funding?: string
          gross_charge_egp?: number
          hold_id?: string
          id?: string
          input_rate_egp_per_m?: number | null
          input_tokens?: number | null
          ledger_id?: string | null
          margin_percent?: number | null
          model?: string
          operation?: string
          output_rate_egp_per_m?: number | null
          output_tokens?: number | null
          price_source?: string
          provider?: string
          provider_cost_usd?: number | null
          rady_ads_support_egp?: number
          status?: string
          support_percent?: number
          system?: Database["public"]["Enums"]["business_system"] | null
          trial_tokens_used?: number
          uncollected_egp?: number
          usd_to_egp?: number | null
          user_charge_egp?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_charges_hold_id_fkey"
            columns: ["hold_id"]
            isOneToOne: true
            referencedRelation: "ai_holds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_charges_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ai_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_charges_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      api_logs: {
        Row: {
          created_at: string
          direction: string
          error: string | null
          id: string
          method: string
          ok: boolean
          request: Json | null
          response: Json | null
          status_code: number | null
          target: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          direction: string
          error?: string | null
          id?: string
          method: string
          ok?: boolean
          request?: Json | null
          response?: Json | null
          status_code?: number | null
          target: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          direction?: string
          error?: string | null
          id?: string
          method?: string
          ok?: boolean
          request?: Json | null
          response?: Json | null
          status_code?: number | null
          target?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      api_settings: {
        Row: {
          created_at: string
          enabled: boolean
          external_enabled: boolean
          external_events: string[]
          external_name: string | null
          external_token_ciphertext: string | null
          external_token_iv: string | null
          external_token_last4: string | null
          external_url: string | null
          key_hash: string | null
          key_last4: string | null
          permissions: Json
          signing_ciphertext: string | null
          signing_iv: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          external_enabled?: boolean
          external_events?: string[]
          external_name?: string | null
          external_token_ciphertext?: string | null
          external_token_iv?: string | null
          external_token_last4?: string | null
          external_url?: string | null
          key_hash?: string | null
          key_last4?: string | null
          permissions?: Json
          signing_ciphertext?: string | null
          signing_iv?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          external_enabled?: boolean
          external_events?: string[]
          external_name?: string | null
          external_token_ciphertext?: string | null
          external_token_iv?: string | null
          external_token_last4?: string | null
          external_url?: string | null
          key_hash?: string | null
          key_last4?: string | null
          permissions?: Json
          signing_ciphertext?: string | null
          signing_iv?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          id: string
          system: Database["public"]["Enums"]["business_system"] | null
          target: string | null
          workspace_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          system?: Database["public"]["Enums"]["business_system"] | null
          target?: string | null
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          system?: Database["public"]["Enums"]["business_system"] | null
          target?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          id: string
          target: string | null
          workspace_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          target?: string | null
          workspace_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
          target?: string | null
          workspace_id?: string | null
        }
        Relationships: []
      }
      billing_settings: {
        Row: {
          cost_source: string
          default_trial_tokens: number
          hold_input_tokens: number
          hold_output_tokens: number
          id: number
          last_sync_at: string | null
          last_sync_status: string | null
          margin_percent: number
          max_support_percent: number
          min_deposit_egp: number
          min_hold_egp: number
          openai_chat_model: string | null
          openai_transcribe_model: string | null
          pricing_enabled: boolean
          updated_at: string
          updated_by: string | null
          usd_to_egp: number
        }
        Insert: {
          cost_source?: string
          default_trial_tokens?: number
          hold_input_tokens?: number
          hold_output_tokens?: number
          id?: number
          last_sync_at?: string | null
          last_sync_status?: string | null
          margin_percent?: number
          max_support_percent?: number
          min_deposit_egp?: number
          min_hold_egp?: number
          openai_chat_model?: string | null
          openai_transcribe_model?: string | null
          pricing_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          usd_to_egp?: number
        }
        Update: {
          cost_source?: string
          default_trial_tokens?: number
          hold_input_tokens?: number
          hold_output_tokens?: number
          id?: number
          last_sync_at?: string | null
          last_sync_status?: string | null
          margin_percent?: number
          max_support_percent?: number
          min_deposit_egp?: number
          min_hold_egp?: number
          openai_chat_model?: string | null
          openai_transcribe_model?: string | null
          pricing_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
          usd_to_egp?: number
        }
        Relationships: []
      }
      bookings: {
        Row: {
          conversation_id: string | null
          created_at: string
          customer_id: string | null
          id: string
          is_active: boolean
          item_id: string | null
          notes: string | null
          scheduled_at: string | null
          status: Database["public"]["Enums"]["booking_status"]
          status_source: string | null
          status_updated_at: string | null
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          conversation_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          is_active?: boolean
          item_id?: string | null
          notes?: string | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          status_source?: string | null
          status_updated_at?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          customer_id?: string | null
          id?: string
          is_active?: boolean
          item_id?: string | null
          notes?: string | null
          scheduled_at?: string | null
          status?: Database["public"]["Enums"]["booking_status"]
          status_source?: string | null
          status_updated_at?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      card_processing_prompts: {
        Row: {
          created_at: string
          id: string
          prompt: string
          stage: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          prompt?: string
          stage: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          prompt?: string
          stage?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_processing_prompts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      card_processing_runs: {
        Row: {
          classified: Json | null
          created_at: string
          decisions: Json | null
          error: string | null
          execution: Json | null
          id: string
          input_media: Json
          input_text: string
          match_file: Json | null
          report: string | null
          stage: number
          status: string
          system: Database["public"]["Enums"]["business_system"]
          understanding: Json | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          classified?: Json | null
          created_at?: string
          decisions?: Json | null
          error?: string | null
          execution?: Json | null
          id?: string
          input_media?: Json
          input_text?: string
          match_file?: Json | null
          report?: string | null
          stage?: number
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          understanding?: Json | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          classified?: Json | null
          created_at?: string
          decisions?: Json | null
          error?: string | null
          execution?: Json | null
          id?: string
          input_media?: Json
          input_text?: string
          match_file?: Json | null
          report?: string | null
          stage?: number
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          understanding?: Json | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_processing_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_numbers: {
        Row: {
          created_at: string
          id: string
          internal_note: string | null
          is_active: boolean
          method: string
          number: string
          owner_name: string | null
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          internal_note?: string | null
          is_active?: boolean
          method?: string
          number: string
          owner_name?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          internal_note?: string | null
          is_active?: boolean
          method?: string
          number?: string
          owner_name?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      catalog_items: {
        Row: {
          ai_settings: Json
          attributes: Json
          created_at: string
          created_by: string | null
          currency: string
          description: string | null
          id: string
          image_url: string | null
          image_urls: string[]
          name: string
          price: number | null
          status: Database["public"]["Enums"]["item_status"]
          summary: string | null
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          ai_settings?: Json
          attributes?: Json
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          id?: string
          image_url?: string | null
          image_urls?: string[]
          name: string
          price?: number | null
          status?: Database["public"]["Enums"]["item_status"]
          summary?: string | null
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          ai_settings?: Json
          attributes?: Json
          created_at?: string
          created_by?: string | null
          currency?: string
          description?: string | null
          id?: string
          image_url?: string | null
          image_urls?: string[]
          name?: string
          price?: number | null
          status?: Database["public"]["Enums"]["item_status"]
          summary?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "catalog_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_connections: {
        Row: {
          channel: Database["public"]["Enums"]["channel_kind"]
          connected_at: string | null
          connected_by: string | null
          created_at: string
          display_name: string | null
          external_id: string | null
          granted_scopes: string[] | null
          id: string
          last_checked_at: string | null
          last_error: string | null
          last_inbound_at: string | null
          last_outbound_at: string | null
          meta_user_id: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          token_expires_at: string | null
          updated_at: string
          webhook_subscribed: boolean
          workspace_id: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["channel_kind"]
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          display_name?: string | null
          external_id?: string | null
          granted_scopes?: string[] | null
          id?: string
          last_checked_at?: string | null
          last_error?: string | null
          last_inbound_at?: string | null
          last_outbound_at?: string | null
          meta_user_id?: string | null
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          token_expires_at?: string | null
          updated_at?: string
          webhook_subscribed?: boolean
          workspace_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["channel_kind"]
          connected_at?: string | null
          connected_by?: string | null
          created_at?: string
          display_name?: string | null
          external_id?: string | null
          granted_scopes?: string[] | null
          id?: string
          last_checked_at?: string | null
          last_error?: string | null
          last_inbound_at?: string | null
          last_outbound_at?: string | null
          meta_user_id?: string | null
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          token_expires_at?: string | null
          updated_at?: string
          webhook_subscribed?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_credentials: {
        Row: {
          channel: Database["public"]["Enums"]["channel_kind"]
          ciphertext: string
          connection_id: string
          created_at: string
          id: string
          iv: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["channel_kind"]
          ciphertext: string
          connection_id: string
          created_at?: string
          id?: string
          iv: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["channel_kind"]
          ciphertext?: string
          connection_id?: string
          created_at?: string
          id?: string
          iv?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_credentials_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: true
            referencedRelation: "channel_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_credentials_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_webhook_events: {
        Row: {
          attempts: number
          channel: Database["public"]["Enums"]["channel_kind"]
          delivery_id: string
          error: string | null
          event: string
          id: string
          next_attempt_at: string
          payload: Json
          processed_at: string | null
          received_at: string
          status: string
          workspace_id: string | null
        }
        Insert: {
          attempts?: number
          channel: Database["public"]["Enums"]["channel_kind"]
          delivery_id: string
          error?: string | null
          event: string
          id?: string
          next_attempt_at?: string
          payload: Json
          processed_at?: string | null
          received_at?: string
          status?: string
          workspace_id?: string | null
        }
        Update: {
          attempts?: number
          channel?: Database["public"]["Enums"]["channel_kind"]
          delivery_id?: string
          error?: string | null
          event?: string
          id?: string
          next_attempt_at?: string
          payload?: Json
          processed_at?: string | null
          received_at?: string
          status?: string
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "channel_webhook_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_events: {
        Row: {
          actor_id: string | null
          conversation_id: string
          created_at: string
          details: Json
          event: string
          id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          actor_id?: string | null
          conversation_id: string
          created_at?: string
          details?: Json
          event: string
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          conversation_id?: string
          created_at?: string
          details?: Json
          event?: string
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_leases: {
        Row: {
          conversation_id: string
          created_at: string
          fencing_token: number
          heartbeat_at: string | null
          locked_by: string | null
          locked_until: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          fencing_token?: number
          heartbeat_at?: string | null
          locked_by?: string | null
          locked_until?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          fencing_token?: number
          heartbeat_at?: string | null
          locked_by?: string | null
          locked_until?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_leases_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          auto_reply_paused: boolean
          channel: Database["public"]["Enums"]["channel_kind"]
          created_at: string
          customer_id: string | null
          id: string
          is_test: boolean
          item_id: string | null
          last_message_at: string | null
          order_draft: Json
          order_id: string | null
          pause_reason: string | null
          status: Database["public"]["Enums"]["conversation_status"]
          subject: string | null
          system: Database["public"]["Enums"]["business_system"]
          unread_count: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          auto_reply_paused?: boolean
          channel?: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id?: string | null
          id?: string
          is_test?: boolean
          item_id?: string | null
          last_message_at?: string | null
          order_draft?: Json
          order_id?: string | null
          pause_reason?: string | null
          status?: Database["public"]["Enums"]["conversation_status"]
          subject?: string | null
          system: Database["public"]["Enums"]["business_system"]
          unread_count?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          auto_reply_paused?: boolean
          channel?: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id?: string | null
          id?: string
          is_test?: boolean
          item_id?: string | null
          last_message_at?: string | null
          order_draft?: Json
          order_id?: string | null
          pause_reason?: string | null
          status?: Database["public"]["Enums"]["conversation_status"]
          subject?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          unread_count?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_channels: {
        Row: {
          channel: Database["public"]["Enums"]["channel_kind"]
          created_at: string
          customer_id: string
          handle: string
          id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id: string
          handle: string
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id?: string
          handle?: string
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_channels_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_channels_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          created_at: string
          email: string | null
          governorate: string | null
          id: string
          is_test: boolean
          name: string
          notes: string | null
          phone: string | null
          status: Database["public"]["Enums"]["record_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          address?: string | null
          created_at?: string
          email?: string | null
          governorate?: string | null
          id?: string
          is_test?: boolean
          name: string
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          address?: string | null
          created_at?: string
          email?: string | null
          governorate?: string | null
          id?: string
          is_test?: boolean
          name?: string
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["record_status"]
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      data_fields: {
        Row: {
          active: boolean
          created_at: string
          data_type: string
          description: string | null
          field_key: string
          id: string
          label: string
          scope: string
          sort_order: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          data_type?: string
          description?: string | null
          field_key: string
          id?: string
          label: string
          scope: string
          sort_order?: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          data_type?: string
          description?: string | null
          field_key?: string
          id?: string
          label?: string
          scope?: string
          sort_order?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_fields_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_attempts: {
        Row: {
          attempt: number
          created_at: string
          delivery_id: string
          error: string | null
          http_status: number | null
          id: string
          outcome: string
          workspace_id: string
        }
        Insert: {
          attempt: number
          created_at?: string
          delivery_id: string
          error?: string | null
          http_status?: number | null
          id?: string
          outcome: string
          workspace_id: string
        }
        Update: {
          attempt?: number
          created_at?: string
          delivery_id?: string
          error?: string | null
          http_status?: number | null
          id?: string
          outcome?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_attempts_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "outbound_deliveries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "delivery_attempts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_requests: {
        Row: {
          amount_egp: number
          cash_number_id: string | null
          created_at: string
          id: string
          ledger_id: string | null
          receipt_path: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_number: string | null
          status: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          amount_egp: number
          cash_number_id?: string | null
          created_at?: string
          id?: string
          ledger_id?: string | null
          receipt_path: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_number?: string | null
          status?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          amount_egp?: number
          cash_number_id?: string | null
          created_at?: string
          id?: string
          ledger_id?: string | null
          receipt_path?: string
          rejection_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sender_number?: string | null
          status?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deposit_requests_cash_number_id_fkey"
            columns: ["cash_number_id"]
            isOneToOne: false
            referencedRelation: "cash_numbers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_requests_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "ai_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deposit_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      engine_events: {
        Row: {
          actor_id: string | null
          attempts: number
          conversation_id: string
          created_at: string
          dedupe_key: string
          error: string | null
          event_type: string
          id: string
          payload: Json
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          actor_id?: string | null
          attempts?: number
          conversation_id: string
          created_at?: string
          dedupe_key: string
          error?: string | null
          event_type: string
          id?: string
          payload?: Json
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          attempts?: number
          conversation_id?: string
          created_at?: string
          dedupe_key?: string
          error?: string | null
          event_type?: string
          id?: string
          payload?: Json
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      engine2_media: {
        Row: {
          created_at: string
          kind: string
          mime: string
          path: string
          system: Database["public"]["Enums"]["business_system"]
          understood: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          kind: string
          mime: string
          path: string
          system: Database["public"]["Enums"]["business_system"]
          understood: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          mime?: string
          path?: string
          system?: Database["public"]["Enums"]["business_system"]
          understood?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine2_media_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      engine2_prompts: {
        Row: {
          attachments: Json
          component: string
          created_at: string
          id: string
          prompt: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attachments?: Json
          component: string
          created_at?: string
          id?: string
          prompt: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attachments?: Json
          component?: string
          created_at?: string
          id?: string
          prompt?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine2_prompts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      engine2_runs: {
        Row: {
          attachments: Json
          context: string
          context_attachments: Json
          conversation_id: string | null
          created_at: string
          created_by: string
          engine_revision: string | null
          error: string | null
          event_id: string | null
          final_attachments: Json
          final_reply: string | null
          id: string
          message: string
          message_id: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          version: string
          workspace_id: string
        }
        Insert: {
          attachments?: Json
          context?: string
          context_attachments?: Json
          conversation_id?: string | null
          created_at?: string
          created_by: string
          engine_revision?: string | null
          error?: string | null
          event_id?: string | null
          final_attachments?: Json
          final_reply?: string | null
          id?: string
          message: string
          message_id?: string | null
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          version: string
          workspace_id: string
        }
        Update: {
          attachments?: Json
          context?: string
          context_attachments?: Json
          conversation_id?: string | null
          created_at?: string
          created_by?: string
          engine_revision?: string | null
          error?: string | null
          event_id?: string | null
          final_attachments?: Json
          final_reply?: string | null
          id?: string
          message?: string
          message_id?: string | null
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          version?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine2_runs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_runs_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "engine_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_runs_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      engine2_steps: {
        Row: {
          component: string
          created_at: string
          duration_ms: number | null
          error: string | null
          id: string
          inputs: Json
          outputs: Json | null
          run_id: string
          stage: number
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          component: string
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          inputs?: Json
          outputs?: Json | null
          run_id: string
          stage: number
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          component?: string
          created_at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          inputs?: Json
          outputs?: Json | null
          run_id?: string
          stage?: number
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "engine2_steps_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "engine2_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "engine2_steps_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      facebook_comment_events: {
        Row: {
          attempts: number
          comment_id: string
          conversation_id: string | null
          created_at: string
          customer_id: string | null
          error: string | null
          from_id: string
          from_name: string | null
          id: string
          message: string
          page_id: string
          parent_id: string | null
          post_id: string | null
          private_reply_id: string | null
          public_reply_id: string | null
          recipient_id: string | null
          reply_source: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attempts?: number
          comment_id: string
          conversation_id?: string | null
          created_at?: string
          customer_id?: string | null
          error?: string | null
          from_id: string
          from_name?: string | null
          id?: string
          message?: string
          page_id: string
          parent_id?: string | null
          post_id?: string | null
          private_reply_id?: string | null
          public_reply_id?: string | null
          recipient_id?: string | null
          reply_source?: string | null
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attempts?: number
          comment_id?: string
          conversation_id?: string | null
          created_at?: string
          customer_id?: string | null
          error?: string | null
          from_id?: string
          from_name?: string | null
          id?: string
          message?: string
          page_id?: string
          parent_id?: string | null
          post_id?: string | null
          private_reply_id?: string | null
          public_reply_id?: string | null
          recipient_id?: string | null
          reply_source?: string | null
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "facebook_comment_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facebook_comment_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "facebook_comment_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      flow_versions: {
        Row: {
          created_at: string
          created_by: string | null
          definition: Json
          flow_id: string
          id: string
          system: Database["public"]["Enums"]["business_system"]
          version: number
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          definition: Json
          flow_id: string
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          version: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          definition?: Json
          flow_id?: string
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          version?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flow_versions_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flow_versions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      flows: {
        Row: {
          created_at: string
          current_version_id: string | null
          description: string | null
          id: string
          item_id: string | null
          managed: boolean
          migrated_at: string | null
          name: string
          status: Database["public"]["Enums"]["flow_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          current_version_id?: string | null
          description?: string | null
          id?: string
          item_id?: string | null
          managed?: boolean
          migrated_at?: string | null
          name: string
          status?: Database["public"]["Enums"]["flow_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          current_version_id?: string | null
          description?: string | null
          id?: string
          item_id?: string | null
          managed?: boolean
          migrated_at?: string | null
          name?: string
          status?: Database["public"]["Enums"]["flow_status"]
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flows_current_version_id_fkey"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "flow_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flows_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "flows_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      guidance_cards_v2: {
        Row: {
          action_attachments: Json
          action_text: string
          condition_ids: string[]
          created_at: string
          customer_trigger: string
          id: string
          reply_attachments: Json
          reply_text: string
          system: Database["public"]["Enums"]["business_system"]
          trigger_attachments: Json
          updated_at: string
          workspace_id: string
        }
        Insert: {
          action_attachments?: Json
          action_text?: string
          condition_ids: string[]
          created_at?: string
          customer_trigger: string
          id?: string
          reply_attachments?: Json
          reply_text: string
          system: Database["public"]["Enums"]["business_system"]
          trigger_attachments?: Json
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action_attachments?: Json
          action_text?: string
          condition_ids?: string[]
          created_at?: string
          customer_trigger?: string
          id?: string
          reply_attachments?: Json
          reply_text?: string
          system?: Database["public"]["Enums"]["business_system"]
          trigger_attachments?: Json
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guidance_cards_v2_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      guidance_decisions: {
        Row: {
          card_ids: string[]
          conversation_id: string
          created_at: string
          data_needed: Json
          data_status: Json
          decision: Json
          event_id: string | null
          general_intent: string | null
          id: string
          message_intent: string | null
          path: string
          path_reason: string | null
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          card_ids?: string[]
          conversation_id: string
          created_at?: string
          data_needed?: Json
          data_status?: Json
          decision?: Json
          event_id?: string | null
          general_intent?: string | null
          id?: string
          message_intent?: string | null
          path: string
          path_reason?: string | null
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          card_ids?: string[]
          conversation_id?: string
          created_at?: string
          data_needed?: Json
          data_status?: Json
          decision?: Json
          event_id?: string | null
          general_intent?: string | null
          id?: string
          message_intent?: string | null
          path?: string
          path_reason?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guidance_decisions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_decisions_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "engine_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_decisions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      intent_evaluations: {
        Row: {
          alternatives: Json
          booking_id: string | null
          change_reason: string | null
          changed: boolean
          confidence: number
          conflicts: Json
          contradicting_evidence: Json
          conversation_id: string
          created_at: string
          customer_id: string | null
          event_id: string | null
          evidence: Json
          general_intent: string | null
          id: string
          input_hash: string | null
          item_id: string | null
          message_intent: string | null
          missing_info: Json
          model: string | null
          needs: Json
          needs_human: boolean
          next_intent: string | null
          order_id: string | null
          previous_intent: string | null
          primary_intent: string | null
          provider: string
          recommended_action: string | null
          rules_version: string
          signals: Json
          state: string
          sub_intents: Json
          system: Database["public"]["Enums"]["business_system"]
          topic_changed: boolean
          workspace_id: string
        }
        Insert: {
          alternatives?: Json
          booking_id?: string | null
          change_reason?: string | null
          changed?: boolean
          confidence?: number
          conflicts?: Json
          contradicting_evidence?: Json
          conversation_id: string
          created_at?: string
          customer_id?: string | null
          event_id?: string | null
          evidence?: Json
          general_intent?: string | null
          id?: string
          input_hash?: string | null
          item_id?: string | null
          message_intent?: string | null
          missing_info?: Json
          model?: string | null
          needs?: Json
          needs_human?: boolean
          next_intent?: string | null
          order_id?: string | null
          previous_intent?: string | null
          primary_intent?: string | null
          provider: string
          recommended_action?: string | null
          rules_version?: string
          signals?: Json
          state: string
          sub_intents?: Json
          system: Database["public"]["Enums"]["business_system"]
          topic_changed?: boolean
          workspace_id: string
        }
        Update: {
          alternatives?: Json
          booking_id?: string | null
          change_reason?: string | null
          changed?: boolean
          confidence?: number
          conflicts?: Json
          contradicting_evidence?: Json
          conversation_id?: string
          created_at?: string
          customer_id?: string | null
          event_id?: string | null
          evidence?: Json
          general_intent?: string | null
          id?: string
          input_hash?: string | null
          item_id?: string | null
          message_intent?: string | null
          missing_info?: Json
          model?: string | null
          needs?: Json
          needs_human?: boolean
          next_intent?: string | null
          order_id?: string | null
          previous_intent?: string | null
          primary_intent?: string | null
          provider?: string
          recommended_action?: string | null
          rules_version?: string
          signals?: Json
          state?: string
          sub_intents?: Json
          system?: Database["public"]["Enums"]["business_system"]
          topic_changed?: boolean
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "intent_evaluations_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "engine_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_evaluations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      intent_reviews: {
        Row: {
          conversation_id: string
          corrected_intent: string
          created_at: string
          estimated_intent: string | null
          evaluation_id: string
          id: string
          note: string | null
          reviewer_id: string
          source: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          conversation_id: string
          corrected_intent: string
          created_at?: string
          estimated_intent?: string | null
          evaluation_id: string
          id?: string
          note?: string | null
          reviewer_id?: string
          source?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          conversation_id?: string
          corrected_intent?: string
          created_at?: string
          estimated_intent?: string | null
          evaluation_id?: string
          id?: string
          note?: string | null
          reviewer_id?: string
          source?: string
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "intent_reviews_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_reviews_evaluation_id_fkey"
            columns: ["evaluation_id"]
            isOneToOne: false
            referencedRelation: "intent_evaluations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "intent_reviews_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      item_audit_log: {
        Row: {
          action: string
          actor_id: string | null
          changes: Json
          created_at: string
          entity: string
          id: string
          item_id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          changes?: Json
          created_at?: string
          entity: string
          id?: string
          item_id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          changes?: Json
          created_at?: string
          entity?: string
          id?: string
          item_id?: string
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_audit_log_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_audit_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      item_field_values: {
        Row: {
          created_at: string
          field_id: string
          id: string
          item_id: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          value: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          field_id: string
          id?: string
          item_id: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          field_id?: string
          id?: string
          item_id?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_field_values_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "data_fields"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_field_values_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_field_values_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      item_knowledge: {
        Row: {
          body: string
          created_at: string
          id: string
          item_id: string
          kind: Database["public"]["Enums"]["knowledge_kind"]
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          body?: string
          created_at?: string
          id?: string
          item_id: string
          kind: Database["public"]["Enums"]["knowledge_kind"]
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          item_id?: string
          kind?: Database["public"]["Enums"]["knowledge_kind"]
          system?: Database["public"]["Enums"]["business_system"]
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_knowledge_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_knowledge_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      item_variants: {
        Row: {
          attributes: Json
          created_at: string
          id: string
          image_url: string | null
          item_id: string
          name: string
          notes: string | null
          option_type: string | null
          price: number | null
          sort_order: number
          status: string
          stock: number | null
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attributes?: Json
          created_at?: string
          id?: string
          image_url?: string | null
          item_id: string
          name: string
          notes?: string | null
          option_type?: string | null
          price?: number | null
          sort_order?: number
          status?: string
          stock?: number | null
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attributes?: Json
          created_at?: string
          id?: string
          image_url?: string | null
          item_id?: string
          name?: string
          notes?: string | null
          option_type?: string | null
          price?: number | null
          sort_order?: number
          status?: string
          stock?: number | null
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "item_variants_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "item_variants_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      merge_info_entries: {
        Row: {
          attachments: Json
          created_at: string
          do_not_use_when: string
          do_not_use_with_whom: string
          id: string
          info_id: string
          info_name: string
          info_value: string
          notes: string
          priority: string
          section_id: string
          section_name: string
          source_method: string
          status: string
          subsection_id: string
          subsection_name: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          usage_conditions: string
          use_when: string
          use_with_whom: string
          workspace_id: string
        }
        Insert: {
          attachments?: Json
          created_at?: string
          do_not_use_when?: string
          do_not_use_with_whom?: string
          id?: string
          info_id: string
          info_name: string
          info_value: string
          notes?: string
          priority?: string
          section_id: string
          section_name: string
          source_method?: string
          status?: string
          subsection_id?: string
          subsection_name?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          usage_conditions?: string
          use_when?: string
          use_with_whom?: string
          workspace_id: string
        }
        Update: {
          attachments?: Json
          created_at?: string
          do_not_use_when?: string
          do_not_use_with_whom?: string
          id?: string
          info_id?: string
          info_name?: string
          info_value?: string
          notes?: string
          priority?: string
          section_id?: string
          section_name?: string
          source_method?: string
          status?: string
          subsection_id?: string
          subsection_name?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          usage_conditions?: string
          use_when?: string
          use_with_whom?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merge_info_entries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      merge_info_issues: {
        Row: {
          created_at: string
          details: string
          id: string
          kind: string
          new_info: Json
          old_entry_id: string | null
          run_id: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          details?: string
          id?: string
          kind: string
          new_info?: Json
          old_entry_id?: string | null
          run_id?: string | null
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          kind?: string
          new_info?: Json
          old_entry_id?: string | null
          run_id?: string | null
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "merge_info_issues_old_entry_id_fkey"
            columns: ["old_entry_id"]
            isOneToOne: false
            referencedRelation: "merge_info_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "merge_info_issues_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "card_processing_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "merge_info_issues_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          attachments: Json
          author_id: string | null
          body: string
          conversation_id: string
          created_at: string
          direction: Database["public"]["Enums"]["message_direction"]
          external_id: string | null
          id: string
          simulated: boolean
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          attachments?: Json
          author_id?: string | null
          body: string
          conversation_id: string
          created_at?: string
          direction: Database["public"]["Enums"]["message_direction"]
          external_id?: string | null
          id?: string
          simulated?: boolean
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          attachments?: Json
          author_id?: string | null
          body?: string
          conversation_id?: string
          created_at?: string
          direction?: Database["public"]["Enums"]["message_direction"]
          external_id?: string | null
          id?: string
          simulated?: boolean
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_admin_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: Json
          id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: Json
          id?: string
        }
        Relationships: []
      }
      meta_data_requests: {
        Row: {
          completed_at: string | null
          confirmation_code: string
          connections_affected: number
          created_at: string
          id: string
          kind: string
          meta_user_id: string
          status: string
        }
        Insert: {
          completed_at?: string | null
          confirmation_code: string
          connections_affected?: number
          created_at?: string
          id?: string
          kind: string
          meta_user_id: string
          status?: string
        }
        Update: {
          completed_at?: string | null
          confirmation_code?: string
          connections_affected?: number
          created_at?: string
          id?: string
          kind?: string
          meta_user_id?: string
          status?: string
        }
        Relationships: []
      }
      meta_oauth_states: {
        Row: {
          consumed_at: string | null
          created_at: string
          error: string | null
          expires_at: string
          granted_scopes: string[] | null
          redirect_uri: string
          state: string
          system: Database["public"]["Enums"]["business_system"]
          user_id: string
          user_token_ciphertext: string | null
          user_token_iv: string | null
          workspace_id: string
        }
        Insert: {
          consumed_at?: string | null
          created_at?: string
          error?: string | null
          expires_at?: string
          granted_scopes?: string[] | null
          redirect_uri: string
          state: string
          system: Database["public"]["Enums"]["business_system"]
          user_id: string
          user_token_ciphertext?: string | null
          user_token_iv?: string | null
          workspace_id: string
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          error?: string | null
          expires_at?: string
          granted_scopes?: string[] | null
          redirect_uri?: string
          state?: string
          system?: Database["public"]["Enums"]["business_system"]
          user_id?: string
          user_token_ciphertext?: string | null
          user_token_iv?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meta_oauth_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_pixel_events: {
        Row: {
          attempts: number
          created_at: string
          event_id: string
          id: string
          kind: string
          last_error: string | null
          occurred_at: string
          order_id: string
          sent_at: string | null
          status: string
          workspace_id: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          event_id: string
          id?: string
          kind: string
          last_error?: string | null
          occurred_at?: string
          order_id: string
          sent_at?: string | null
          status?: string
          workspace_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          event_id?: string
          id?: string
          kind?: string
          last_error?: string | null
          occurred_at?: string
          order_id?: string
          sent_at?: string | null
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meta_pixel_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meta_pixel_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_pixel_settings: {
        Row: {
          created_at: string
          enabled: boolean
          pixel_id: string | null
          test_event_code: string | null
          token_ciphertext: string | null
          token_iv: string | null
          token_last4: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          pixel_id?: string | null
          test_event_code?: string | null
          token_ciphertext?: string | null
          token_iv?: string | null
          token_last4?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          pixel_id?: string | null
          test_event_code?: string | null
          token_ciphertext?: string | null
          token_iv?: string | null
          token_last4?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meta_pixel_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_settings: {
        Row: {
          app_id: string | null
          app_secret_ciphertext: string | null
          app_secret_iv: string | null
          app_secret_last4: string | null
          app_secret_updated_at: string | null
          created_at: string
          graph_version: string
          id: number
          public_base_url: string | null
          updated_at: string
          updated_by: string | null
          verify_token_ciphertext: string | null
          verify_token_iv: string | null
          verify_token_last4: string | null
          verify_token_updated_at: string | null
          wa_config_id: string | null
          wa_phone_number_id: string | null
          wa_token_ciphertext: string | null
          wa_token_iv: string | null
          wa_token_last4: string | null
          wa_token_updated_at: string | null
          wa_verify_ciphertext: string | null
          wa_verify_iv: string | null
          wa_verify_last4: string | null
          wa_verify_updated_at: string | null
          wa_waba_id: string | null
          wa_webhook_test_at: string | null
          wa_webhook_test_error: string | null
          wa_webhook_test_ok: boolean | null
        }
        Insert: {
          app_id?: string | null
          app_secret_ciphertext?: string | null
          app_secret_iv?: string | null
          app_secret_last4?: string | null
          app_secret_updated_at?: string | null
          created_at?: string
          graph_version?: string
          id?: number
          public_base_url?: string | null
          updated_at?: string
          updated_by?: string | null
          verify_token_ciphertext?: string | null
          verify_token_iv?: string | null
          verify_token_last4?: string | null
          verify_token_updated_at?: string | null
          wa_config_id?: string | null
          wa_phone_number_id?: string | null
          wa_token_ciphertext?: string | null
          wa_token_iv?: string | null
          wa_token_last4?: string | null
          wa_token_updated_at?: string | null
          wa_verify_ciphertext?: string | null
          wa_verify_iv?: string | null
          wa_verify_last4?: string | null
          wa_verify_updated_at?: string | null
          wa_waba_id?: string | null
          wa_webhook_test_at?: string | null
          wa_webhook_test_error?: string | null
          wa_webhook_test_ok?: boolean | null
        }
        Update: {
          app_id?: string | null
          app_secret_ciphertext?: string | null
          app_secret_iv?: string | null
          app_secret_last4?: string | null
          app_secret_updated_at?: string | null
          created_at?: string
          graph_version?: string
          id?: number
          public_base_url?: string | null
          updated_at?: string
          updated_by?: string | null
          verify_token_ciphertext?: string | null
          verify_token_iv?: string | null
          verify_token_last4?: string | null
          verify_token_updated_at?: string | null
          wa_config_id?: string | null
          wa_phone_number_id?: string | null
          wa_token_ciphertext?: string | null
          wa_token_iv?: string | null
          wa_token_last4?: string | null
          wa_token_updated_at?: string | null
          wa_verify_ciphertext?: string | null
          wa_verify_iv?: string | null
          wa_verify_last4?: string | null
          wa_verify_updated_at?: string | null
          wa_waba_id?: string | null
          wa_webhook_test_at?: string | null
          wa_webhook_test_error?: string | null
          wa_webhook_test_ok?: boolean | null
        }
        Relationships: []
      }
      openai_credentials: {
        Row: {
          ciphertext: string
          enabled: boolean
          iv: string
          kind: string
          last_test_at: string | null
          last_test_message: string | null
          last_test_status: string | null
          last4: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          ciphertext: string
          enabled?: boolean
          iv: string
          kind: string
          last_test_at?: string | null
          last_test_message?: string | null
          last_test_status?: string | null
          last4: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          ciphertext?: string
          enabled?: boolean
          iv?: string
          kind?: string
          last_test_at?: string | null
          last_test_message?: string | null
          last_test_status?: string | null
          last4?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      order_items: {
        Row: {
          created_at: string
          id: string
          item_id: string | null
          item_name: string
          order_id: string
          quantity: number
          system: Database["public"]["Enums"]["business_system"]
          total_price: number | null
          unit_price: number | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          item_id?: string | null
          item_name: string
          order_id: string
          quantity?: number
          system?: Database["public"]["Enums"]["business_system"]
          total_price?: number | null
          unit_price?: number | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string | null
          item_name?: string
          order_id?: string
          quantity?: number
          system?: Database["public"]["Enums"]["business_system"]
          total_price?: number | null
          unit_price?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_items_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          conversation_id: string | null
          created_at: string
          currency: string
          customer_id: string | null
          id: string
          is_active: boolean
          is_test: boolean
          lifecycle: string
          notes: string | null
          phone: string | null
          recipient_name: string | null
          reference: string | null
          shipping_address: string | null
          shipping_amount: number | null
          shipping_city: string | null
          status: Database["public"]["Enums"]["order_status"]
          status_source: string | null
          status_updated_at: string | null
          subtotal: number | null
          system: Database["public"]["Enums"]["business_system"]
          total: number | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          conversation_id?: string | null
          created_at?: string
          currency?: string
          customer_id?: string | null
          id?: string
          is_active?: boolean
          is_test?: boolean
          lifecycle?: string
          notes?: string | null
          phone?: string | null
          recipient_name?: string | null
          reference?: string | null
          shipping_address?: string | null
          shipping_amount?: number | null
          shipping_city?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          status_source?: string | null
          status_updated_at?: string | null
          subtotal?: number | null
          system?: Database["public"]["Enums"]["business_system"]
          total?: number | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          currency?: string
          customer_id?: string | null
          id?: string
          is_active?: boolean
          is_test?: boolean
          lifecycle?: string
          notes?: string | null
          phone?: string | null
          recipient_name?: string | null
          reference?: string | null
          shipping_address?: string | null
          shipping_amount?: number | null
          shipping_city?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          status_source?: string | null
          status_updated_at?: string | null
          subtotal?: number | null
          system?: Database["public"]["Enums"]["business_system"]
          total?: number | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      outbound_deliveries: {
        Row: {
          attempts: number
          channel: Database["public"]["Enums"]["channel_kind"]
          conversation_id: string
          created_at: string
          external_message_id: string | null
          id: string
          idempotency_key: string
          last_error: string | null
          max_attempts: number
          next_attempt_at: string
          reply_draft_id: string
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attempts?: number
          channel: Database["public"]["Enums"]["channel_kind"]
          conversation_id: string
          created_at?: string
          external_message_id?: string | null
          id?: string
          idempotency_key: string
          last_error?: string | null
          max_attempts?: number
          next_attempt_at?: string
          reply_draft_id: string
          status?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attempts?: number
          channel?: Database["public"]["Enums"]["channel_kind"]
          conversation_id?: string
          created_at?: string
          external_message_id?: string | null
          id?: string
          idempotency_key?: string
          last_error?: string | null
          max_attempts?: number
          next_attempt_at?: string
          reply_draft_id?: string
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbound_deliveries_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_deliveries_reply_draft_id_fkey"
            columns: ["reply_draft_id"]
            isOneToOne: true
            referencedRelation: "reply_drafts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbound_deliveries_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_vault: {
        Row: {
          created_at: string
          id: number
          master_key: string
        }
        Insert: {
          created_at?: string
          id?: number
          master_key: string
        }
        Update: {
          created_at?: string
          id?: number
          master_key?: string
        }
        Relationships: []
      }
      product_recommendations: {
        Row: {
          active: boolean
          created_at: string
          description: string
          id: string
          item_id: string | null
          name: string
          offer_type: string
          system: Database["public"]["Enums"]["business_system"]
          terms: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          item_id?: string | null
          name: string
          offer_type?: string
          system: Database["public"]["Enums"]["business_system"]
          terms?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          description?: string
          id?: string
          item_id?: string | null
          name?: string
          offer_type?: string
          system?: Database["public"]["Enums"]["business_system"]
          terms?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_recommendations_base_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_recommendations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active_system: Database["public"]["Enums"]["business_system"]
          active_workspace_id: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          active_system?: Database["public"]["Enums"]["business_system"]
          active_workspace_id?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          active_system?: Database["public"]["Enums"]["business_system"]
          active_workspace_id?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_active_workspace_id_fkey"
            columns: ["active_workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      rady_support_codes: {
        Row: {
          archived: boolean
          code: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          max_uses: number | null
          note: string | null
          support_percent: number
          times_used: number
          updated_at: string
        }
        Insert: {
          archived?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          note?: string | null
          support_percent: number
          times_used?: number
          updated_at?: string
        }
        Update: {
          archived?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          note?: string | null
          support_percent?: number
          times_used?: number
          updated_at?: string
        }
        Relationships: []
      }
      record_field_values: {
        Row: {
          created_at: string
          field_id: string
          id: string
          record_id: string
          scope: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          value: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          field_id: string
          id?: string
          record_id: string
          scope: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          field_id?: string
          id?: string
          record_id?: string
          scope?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_field_values_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "data_fields"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "record_field_values_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_conditions: {
        Row: {
          attachments: Json
          category: string
          created_at: string
          criterion: string
          id: string
          is_default: boolean
          label: string
          sort_order: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          attachments?: Json
          category: string
          created_at?: string
          criterion?: string
          id?: string
          is_default?: boolean
          label: string
          sort_order?: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          attachments?: Json
          category?: string
          created_at?: string
          criterion?: string
          id?: string
          is_default?: boolean
          label?: string
          sort_order?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_conditions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_conditions_seeded: {
        Row: {
          seeded_at: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          seeded_at?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          seeded_at?: string
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_conditions_seeded_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_drafts: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          attachments: Json
          body: string
          conversation_id: string
          created_at: string
          created_by: string | null
          event_id: string | null
          execution_id: string | null
          hold_reason: string | null
          id: string
          intent_evaluation_id: string | null
          message_id: string | null
          mode: string
          node_id: string | null
          origin: string
          sent_at: string | null
          sources: Json
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          attachments?: Json
          body?: string
          conversation_id: string
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          execution_id?: string | null
          hold_reason?: string | null
          id?: string
          intent_evaluation_id?: string | null
          message_id?: string | null
          mode: string
          node_id?: string | null
          origin: string
          sent_at?: string | null
          sources?: Json
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          attachments?: Json
          body?: string
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          event_id?: string | null
          execution_id?: string | null
          hold_reason?: string | null
          id?: string
          intent_evaluation_id?: string | null
          message_id?: string | null
          mode?: string
          node_id?: string | null
          origin?: string
          sent_at?: string | null
          sources?: Json
          status?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_drafts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_drafts_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "engine_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_drafts_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_drafts_intent_evaluation_id_fkey"
            columns: ["intent_evaluation_id"]
            isOneToOne: false
            referencedRelation: "intent_evaluations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_drafts_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reply_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reply_engine_prompts: {
        Row: {
          created_at: string
          id: string
          prompt: string
          stage: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          prompt?: string
          stage: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          prompt?: string
          stage?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reply_engine_prompts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_rates: {
        Row: {
          created_at: string
          id: string
          price: number
          region: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          price: number
          region: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          price?: number
          region?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipping_rates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      system_inquiry_messages: {
        Row: {
          created_at: string
          diagnosis: Json | null
          id: string
          image_url: string | null
          role: string
          system: Database["public"]["Enums"]["business_system"]
          text: string
          thread_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          diagnosis?: Json | null
          id?: string
          image_url?: string | null
          role: string
          system: Database["public"]["Enums"]["business_system"]
          text: string
          thread_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          diagnosis?: Json | null
          id?: string
          image_url?: string | null
          role?: string
          system?: Database["public"]["Enums"]["business_system"]
          text?: string
          thread_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_inquiry_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "system_inquiry_threads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "system_inquiry_messages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      system_inquiry_threads: {
        Row: {
          created_at: string
          created_by: string | null
          focus_conversation_id: string | null
          id: string
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          focus_conversation_id?: string | null
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          title?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          focus_conversation_id?: string | null
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_inquiry_threads_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          active_reply_engine: string
          ai_instructions: string | null
          ai_language: string
          ai_tone: string
          auto_reply_enabled: boolean
          created_at: string
          default_shipping_fee: number | null
          followup_settings: Json
          handoff_rules: string | null
          id: string
          reply_debounce_ms: number
          reply_engine_revision: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          active_reply_engine?: string
          ai_instructions?: string | null
          ai_language?: string
          ai_tone?: string
          auto_reply_enabled?: boolean
          created_at?: string
          default_shipping_fee?: number | null
          followup_settings?: Json
          handoff_rules?: string | null
          id?: string
          reply_debounce_ms?: number
          reply_engine_revision?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active_reply_engine?: string
          ai_instructions?: string | null
          ai_language?: string
          ai_tone?: string
          auto_reply_enabled?: boolean
          created_at?: string
          default_shipping_fee?: number | null
          followup_settings?: Json
          handoff_rules?: string | null
          id?: string
          reply_debounce_ms?: number
          reply_engine_revision?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      test_reply_reviews: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          message_id: string
          reviewed_by: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          verdict: string
          workspace_id: string
        }
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          message_id: string
          reviewed_by?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          verdict: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          message_id?: string
          reviewed_by?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          verdict?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "test_reply_reviews_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_reply_reviews_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "test_reply_reviews_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_records: {
        Row: {
          cost: number | null
          cost_source: string | null
          created_at: string
          id: string
          idempotency_key: string
          metric: string
          provider: string | null
          quantity: number
          reference: string | null
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          cost?: number | null
          cost_source?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          metric: string
          provider?: string | null
          quantity?: number
          reference?: string | null
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          cost?: number | null
          cost_source?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          metric?: string
          provider?: string | null
          quantity?: number
          reference?: string | null
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_records_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      variant_field_values: {
        Row: {
          created_at: string
          field_id: string
          id: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          value: string
          variant_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          field_id: string
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value: string
          variant_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          field_id?: string
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          value?: string
          variant_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "variant_field_values_field_id_fkey"
            columns: ["field_id"]
            isOneToOne: false
            referencedRelation: "data_fields"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_field_values_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "item_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_field_values_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_transactions: {
        Row: {
          actor_id: string | null
          amount: number
          balance_after: number
          created_at: string
          id: string
          idempotency_key: string
          kind: string
          reference: string | null
          source: string
          status: string
          system: Database["public"]["Enums"]["business_system"] | null
          workspace_id: string
        }
        Insert: {
          actor_id?: string | null
          amount: number
          balance_after: number
          created_at?: string
          id?: string
          idempotency_key: string
          kind: string
          reference?: string | null
          source: string
          status?: string
          system?: Database["public"]["Enums"]["business_system"] | null
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          balance_after?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          kind?: string
          reference?: string | null
          source?: string
          status?: string
          system?: Database["public"]["Enums"]["business_system"] | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      wallets: {
        Row: {
          balance: number
          currency: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          balance?: number
          currency?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          balance?: number
          currency?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_execution_steps: {
        Row: {
          created_at: string
          event_id: string | null
          execution_id: string
          id: string
          node_id: string
          node_type: string
          outcome: string
          reason: string | null
          result: Json
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Insert: {
          created_at?: string
          event_id?: string | null
          execution_id: string
          id?: string
          node_id: string
          node_type: string
          outcome: string
          reason?: string | null
          result?: Json
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          created_at?: string
          event_id?: string | null
          execution_id?: string
          id?: string
          node_id?: string
          node_type?: string
          outcome?: string
          reason?: string | null
          result?: Json
          system?: Database["public"]["Enums"]["business_system"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_execution_steps_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "engine_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_execution_steps_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "workflow_executions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_execution_steps_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_executions: {
        Row: {
          context: Json
          conversation_id: string
          created_at: string
          current_node: string | null
          error: string | null
          flow_id: string
          flow_version_id: string
          id: string
          status: string
          step_budget: number
          step_count: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        Insert: {
          context?: Json
          conversation_id: string
          created_at?: string
          current_node?: string | null
          error?: string | null
          flow_id: string
          flow_version_id: string
          id?: string
          status: string
          step_budget?: number
          step_count?: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          context?: Json
          conversation_id?: string
          created_at?: string
          current_node?: string | null
          error?: string | null
          flow_id?: string
          flow_version_id?: string
          id?: string
          status?: string
          step_budget?: number
          step_count?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_executions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_flow_id_fkey"
            columns: ["flow_id"]
            isOneToOne: false
            referencedRelation: "flows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_flow_version_id_fkey"
            columns: ["flow_version_id"]
            isOneToOne: false
            referencedRelation: "flow_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_executions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_knowledge: {
        Row: {
          active: boolean
          body: string
          created_at: string
          created_by: string | null
          id: string
          keywords: string[]
          kind: Database["public"]["Enums"]["knowledge_kind"]
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          active?: boolean
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          keywords?: string[]
          kind: Database["public"]["Enums"]["knowledge_kind"]
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          keywords?: string[]
          kind?: Database["public"]["Enums"]["knowledge_kind"]
          system?: Database["public"]["Enums"]["business_system"]
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_knowledge_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["workspace_role"]
          status: Database["public"]["Enums"]["record_status"]
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          status?: Database["public"]["Enums"]["record_status"]
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_support_codes: {
        Row: {
          activated_at: string
          activated_by: string | null
          code: string
          code_id: string
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          status: string
          support_percent: number
          workspace_id: string
        }
        Insert: {
          activated_at?: string
          activated_by?: string | null
          code: string
          code_id: string
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          status?: string
          support_percent: number
          workspace_id: string
        }
        Update: {
          activated_at?: string
          activated_by?: string | null
          code?: string
          code_id?: string
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          status?: string
          support_percent?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_support_codes_code_id_fkey"
            columns: ["code_id"]
            isOneToOne: false
            referencedRelation: "rady_support_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_support_codes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
          status: Database["public"]["Enums"]["record_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id: string
          status?: Database["public"]["Enums"]["record_status"]
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          status?: Database["public"]["Enums"]["record_status"]
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_conversation_lease: {
        Args: { _conv: string; _owner: string; _ttl_seconds?: number }
        Returns: number
      }
      activate_support_code: {
        Args: { _code: string; _ws: string }
        Returns: {
          activated_at: string
          activated_by: string | null
          code: string
          code_id: string
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          status: string
          support_percent: number
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "workspace_support_codes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      active_cash_numbers: {
        Args: never
        Returns: {
          id: string
          method: string
          number: string
          owner_name: string
          sort_order: number
        }[]
      }
      admin_adjust_balance: {
        Args: {
          _amount: number
          _key: string
          _kind: string
          _note: string
          _ws: string
        }
        Returns: {
          actor_id: string | null
          amount_egp: number
          balance_after: number
          created_at: string
          currency: string
          description: string | null
          id: string
          idempotency_key: string
          kind: string
          reference: string | null
          source: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_ledger"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_set_trial_tokens: {
        Args: { _tokens: number; _ws: string }
        Returns: undefined
      }
      ai_hold: {
        Args: {
          _est_input: number
          _est_output: number
          _key: string
          _model: string
          _operation: string
          _provider: string
          _reference?: string
          _system?: Database["public"]["Enums"]["business_system"]
          _ws: string
        }
        Returns: {
          closed_at: string | null
          created_at: string
          expires_at: string
          failure_reason: string | null
          funding: string
          held_egp: number
          held_tokens: number
          id: string
          idempotency_key: string
          input_rate_egp_per_m: number | null
          input_usd_per_m: number | null
          margin_percent: number | null
          model: string
          operation: string
          output_rate_egp_per_m: number | null
          output_usd_per_m: number | null
          price_source: string
          provider: string
          rate_id: string | null
          reference: string | null
          status: string
          support_percent: number
          system: Database["public"]["Enums"]["business_system"] | null
          usd_to_egp: number | null
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_holds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_ledger_post: {
        Args: {
          _actor?: string
          _amount: number
          _description?: string
          _key: string
          _kind: string
          _reference?: string
          _source: string
          _ws: string
        }
        Returns: {
          actor_id: string | null
          amount_egp: number
          balance_after: number
          created_at: string
          currency: string
          description: string | null
          id: string
          idempotency_key: string
          kind: string
          reference: string | null
          source: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_ledger"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_release: {
        Args: { _hold: string; _reason: string; _status?: string }
        Returns: {
          closed_at: string | null
          created_at: string
          expires_at: string
          failure_reason: string | null
          funding: string
          held_egp: number
          held_tokens: number
          id: string
          idempotency_key: string
          input_rate_egp_per_m: number | null
          input_usd_per_m: number | null
          margin_percent: number | null
          model: string
          operation: string
          output_rate_egp_per_m: number | null
          output_usd_per_m: number | null
          price_source: string
          provider: string
          rate_id: string | null
          reference: string | null
          status: string
          support_percent: number
          system: Database["public"]["Enums"]["business_system"] | null
          usd_to_egp: number | null
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_holds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ai_sell_rate: {
        Args: { _fx: number; _margin: number; _usd_per_m: number }
        Returns: number
      }
      ai_settle: {
        Args: { _hold: string; _input: number; _output: number }
        Returns: {
          balance_after: number | null
          created_at: string
          estimated_cost_usd: number | null
          failure_reason: string | null
          funding: string
          gross_charge_egp: number
          hold_id: string
          id: string
          input_rate_egp_per_m: number | null
          input_tokens: number | null
          ledger_id: string | null
          margin_percent: number | null
          model: string
          operation: string
          output_rate_egp_per_m: number | null
          output_tokens: number | null
          price_source: string
          provider: string
          provider_cost_usd: number | null
          rady_ads_support_egp: number
          status: string
          support_percent: number
          system: Database["public"]["Enums"]["business_system"] | null
          trial_tokens_used: number
          uncollected_egp: number
          usd_to_egp: number | null
          user_charge_egp: number
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ai_usage_charges"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      approve_payment_request: {
        Args: { _id: string }
        Returns: {
          amount_egp: number
          cash_number_id: string | null
          created_at: string
          id: string
          ledger_id: string | null
          receipt_path: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_number: string | null
          status: string
          user_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "deposit_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_deposit_request: {
        Args: {
          _amount: number
          _cash_number: string
          _receipt_path: string
          _sender: string
          _ws: string
        }
        Returns: {
          amount_egp: number
          cash_number_id: string | null
          created_at: string
          id: string
          ledger_id: string | null
          receipt_path: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_number: string | null
          status: string
          user_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "deposit_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_workspace: {
        Args: {
          _name: string
          _system: Database["public"]["Enums"]["business_system"]
        }
        Returns: string
      }
      ensure_ai_account: { Args: { _ws: string }; Returns: undefined }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      has_workspace_role: {
        Args: {
          _roles: Database["public"]["Enums"]["workspace_role"][]
          _user: string
          _ws: string
        }
        Returns: boolean
      }
      is_platform_admin: { Args: never; Returns: boolean }
      is_workspace_member: {
        Args: { _user: string; _ws: string }
        Returns: boolean
      }
      lease_caller_allowed: { Args: { _conv: string }; Returns: string }
      pricing_cron_status: { Args: never; Returns: Json }
      reject_payment_request: {
        Args: { _id: string; _reason: string }
        Returns: {
          amount_egp: number
          cash_number_id: string | null
          created_at: string
          id: string
          ledger_id: string | null
          receipt_path: string
          rejection_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sender_number: string | null
          status: string
          user_id: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "deposit_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      release_conversation_lease: {
        Args: { _conv: string; _owner: string; _token: number }
        Returns: boolean
      }
      release_stale_ai_holds: { Args: { _limit?: number }; Returns: number }
      renew_conversation_lease: {
        Args: {
          _conv: string
          _owner: string
          _token: number
          _ttl_seconds?: number
        }
        Returns: boolean
      }
      resolve_reply_conflict: {
        Args: {
          _body: string
          _choice: string
          _expected_a?: string
          _expected_b?: string
          _item?: string
          _note?: string
          _source_a: string
          _source_b: string
          _system: Database["public"]["Enums"]["business_system"]
          _title: string
          _workspace: string
        }
        Returns: string
      }
      revoke_workspace_support: {
        Args: { _reason: string; _ws: string }
        Returns: undefined
      }
      seed_reply_conditions: {
        Args: {
          _system: Database["public"]["Enums"]["business_system"]
          _ws: string
        }
        Returns: undefined
      }
      set_active_workspace: { Args: { _ws: string }; Returns: undefined }
      set_reply_engine: {
        Args: { _enabled: boolean; _engine: string; _ws: string }
        Returns: {
          active_reply_engine: string
          ai_instructions: string | null
          ai_language: string
          ai_tone: string
          auto_reply_enabled: boolean
          created_at: string
          default_shipping_fee: number | null
          followup_settings: Json
          handoff_rules: string | null
          id: string
          reply_debounce_ms: number
          reply_engine_revision: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "system_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      verify_pricing_cron_token: { Args: { _token: string }; Returns: boolean }
      wallet_post: {
        Args: {
          _actor?: string
          _amount: number
          _key: string
          _kind: string
          _reference?: string
          _source: string
          _system?: Database["public"]["Enums"]["business_system"]
          _ws: string
        }
        Returns: {
          actor_id: string | null
          amount: number
          balance_after: number
          created_at: string
          id: string
          idempotency_key: string
          kind: string
          reference: string | null
          source: string
          status: string
          system: Database["public"]["Enums"]["business_system"] | null
          workspace_id: string
        }
        SetofOptions: {
          from: "*"
          to: "wallet_transactions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      app_role: "platform_admin"
      booking_status:
        | "pending"
        | "confirmed"
        | "completed"
        | "cancelled"
        | "no_show"
      business_system: "services" | "ecommerce"
      channel_kind: "messenger" | "whatsapp" | "other"
      conversation_status: "open" | "needs_human" | "closed"
      flow_status: "draft" | "active" | "archived"
      item_status: "draft" | "active" | "archived"
      knowledge_kind: "policy" | "faq" | "rule"
      message_direction: "inbound" | "outbound" | "note"
      order_status:
        | "pending"
        | "confirmed"
        | "shipped"
        | "delivered"
        | "cancelled"
        | "returned"
        | "review"
        | "deferred"
        | "partially_delivered"
        | "partially_returned"
      record_status: "active" | "archived"
      review_status: "pending" | "approved" | "rejected" | "edited"
      workspace_role: "owner" | "admin" | "member"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["platform_admin"],
      booking_status: [
        "pending",
        "confirmed",
        "completed",
        "cancelled",
        "no_show",
      ],
      business_system: ["services", "ecommerce"],
      channel_kind: ["messenger", "whatsapp", "other"],
      conversation_status: ["open", "needs_human", "closed"],
      flow_status: ["draft", "active", "archived"],
      item_status: ["draft", "active", "archived"],
      knowledge_kind: ["policy", "faq", "rule"],
      message_direction: ["inbound", "outbound", "note"],
      order_status: [
        "pending",
        "confirmed",
        "shipped",
        "delivered",
        "cancelled",
        "returned",
        "review",
        "deferred",
        "partially_delivered",
        "partially_returned",
      ],
      record_status: ["active", "archived"],
      review_status: ["pending", "approved", "rejected", "edited"],
      workspace_role: ["owner", "admin", "member"],
    },
  },
} as const
