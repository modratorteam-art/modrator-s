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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          details: NonNullable<Json>
          error: string | null
          finished_at: string | null
          id: string
          period_end: string | null
          period_start: string | null
          started_at: string
          status: string
          trigger: string
        }
        ComputedFields: never
        Insert: {
          details?: NonNullable<Json>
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
          details?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          permissions: NonNullable<Json>
          signing_ciphertext: string | null
          signing_iv: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        ComputedFields: never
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
          permissions?: NonNullable<Json>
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
          permissions?: NonNullable<Json>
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
      architecture_action_executions: {
        Row: {
          action_type: string
          conversation_id: string | null
          created_at: string
          id: string
          idempotency_key: string
          mode: string
          result: NonNullable<Json>
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          mode?: string
          result?: NonNullable<Json>
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          action_type?: string
          conversation_id?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          mode?: string
          result?: NonNullable<Json>
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_action_executions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_change_logs: {
        Row: {
          architecture_version_id: string
          changed_at: string
          changed_by: string | null
          entity_id: string | null
          entity_type: string
          id: string
          new_value: Json | null
          old_value: Json | null
          operation: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          changed_at?: string
          changed_by?: string | null
          entity_id?: string | null
          entity_type: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          operation: string
        }
        Update: {
          architecture_version_id?: string
          changed_at?: string
          changed_by?: string | null
          entity_id?: string | null
          entity_type?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
          operation?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_change_logs_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_connections: {
        Row: {
          architecture_version_id: string
          connection_label: string | null
          connection_type: string
          created_at: string
          display_settings: NonNullable<Json>
          id: string
          order_index: number
          source_node_id: string
          target_node_id: string
          transition_condition: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          connection_label?: string | null
          connection_type?: string
          created_at?: string
          display_settings?: NonNullable<Json>
          id?: string
          order_index?: number
          source_node_id: string
          target_node_id: string
          transition_condition?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          architecture_version_id?: string
          connection_label?: string | null
          connection_type?: string
          created_at?: string
          display_settings?: NonNullable<Json>
          id?: string
          order_index?: number
          source_node_id?: string
          target_node_id?: string
          transition_condition?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_connections_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_connections_source_node_id_fkey"
            columns: ["source_node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_connections_target_node_id_fkey"
            columns: ["target_node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_data_fields: {
        Row: {
          allowed_values: Json | null
          architecture_version_id: string
          created_at: string
          data_type: string
          description: string | null
          field_category: string
          field_code: string
          field_name: string
          id: string
          is_required: boolean
          line_id: string | null
          order_index: number
          primary_data_source_id: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          allowed_values?: Json | null
          architecture_version_id: string
          created_at?: string
          data_type?: string
          description?: string | null
          field_category: string
          field_code: string
          field_name: string
          id?: string
          is_required?: boolean
          line_id?: string | null
          order_index?: number
          primary_data_source_id?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          allowed_values?: Json | null
          architecture_version_id?: string
          created_at?: string
          data_type?: string
          description?: string | null
          field_category?: string
          field_code?: string
          field_name?: string
          id?: string
          is_required?: boolean
          line_id?: string | null
          order_index?: number
          primary_data_source_id?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_data_fields_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_data_fields_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "architecture_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_data_fields_primary_data_source_id_fkey"
            columns: ["primary_data_source_id"]
            isOneToOne: false
            referencedRelation: "architecture_data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_data_fields_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_data_sources: {
        Row: {
          architecture_version_id: string
          created_at: string
          data_format: string | null
          description: string | null
          id: string
          location_reference: string | null
          source_code: string
          source_name: string
          source_type: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          created_at?: string
          data_format?: string | null
          description?: string | null
          id?: string
          location_reference?: string | null
          source_code: string
          source_name: string
          source_type?: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          architecture_version_id?: string
          created_at?: string
          data_format?: string | null
          description?: string | null
          id?: string
          location_reference?: string | null
          source_code?: string
          source_name?: string
          source_type?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_data_sources_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_data_sources_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_lines: {
        Row: {
          architecture_version_id: string
          created_at: string
          description: string | null
          id: string
          line_code: string
          line_name: string
          order_index: number
          path_id: string | null
          philosophy: string | null
          stage_id: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          created_at?: string
          description?: string | null
          id?: string
          line_code: string
          line_name: string
          order_index?: number
          path_id?: string | null
          philosophy?: string | null
          stage_id: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          architecture_version_id?: string
          created_at?: string
          description?: string | null
          id?: string
          line_code?: string
          line_name?: string
          order_index?: number
          path_id?: string | null
          philosophy?: string | null
          stage_id?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_lines_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_lines_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "architecture_paths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_lines_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "architecture_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_lines_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_node_data_sources: {
        Row: {
          conditions: string | null
          created_at: string
          data_source_id: string
          id: string
          node_id: string
          usage_description: string | null
        }
        ComputedFields: never
        Insert: {
          conditions?: string | null
          created_at?: string
          data_source_id: string
          id?: string
          node_id: string
          usage_description?: string | null
        }
        Update: {
          conditions?: string | null
          created_at?: string
          data_source_id?: string
          id?: string
          node_id?: string
          usage_description?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "architecture_node_data_sources_data_source_id_fkey"
            columns: ["data_source_id"]
            isOneToOne: false
            referencedRelation: "architecture_data_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_node_data_sources_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_node_inputs: {
        Row: {
          conditions: string | null
          created_at: string
          data_format: string | null
          data_type: string | null
          description: string | null
          example_value: string | null
          id: string
          input_code: string
          input_name: string
          node_id: string
          order_index: number
          processing_notes: string | null
          required: boolean
          source_reference: string | null
          source_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conditions?: string | null
          created_at?: string
          data_format?: string | null
          data_type?: string | null
          description?: string | null
          example_value?: string | null
          id?: string
          input_code: string
          input_name: string
          node_id: string
          order_index?: number
          processing_notes?: string | null
          required?: boolean
          source_reference?: string | null
          source_type?: string
          updated_at?: string
        }
        Update: {
          conditions?: string | null
          created_at?: string
          data_format?: string | null
          data_type?: string | null
          description?: string | null
          example_value?: string | null
          id?: string
          input_code?: string
          input_name?: string
          node_id?: string
          order_index?: number
          processing_notes?: string | null
          required?: boolean
          source_reference?: string | null
          source_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_node_inputs_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_node_outputs: {
        Row: {
          conditions: string | null
          created_at: string
          data_format: string | null
          data_type: string | null
          description: string | null
          destination_node_id: string | null
          example_value: string | null
          id: string
          node_id: string
          order_index: number
          output_code: string
          output_name: string
          required: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conditions?: string | null
          created_at?: string
          data_format?: string | null
          data_type?: string | null
          description?: string | null
          destination_node_id?: string | null
          example_value?: string | null
          id?: string
          node_id: string
          order_index?: number
          output_code: string
          output_name: string
          required?: boolean
          updated_at?: string
        }
        Update: {
          conditions?: string | null
          created_at?: string
          data_format?: string | null
          data_type?: string | null
          description?: string | null
          destination_node_id?: string | null
          example_value?: string | null
          id?: string
          node_id?: string
          order_index?: number
          output_code?: string
          output_name?: string
          required?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_node_outputs_destination_node_id_fkey"
            columns: ["destination_node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_node_outputs_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_nodes: {
        Row: {
          ai_instructions: string | null
          ai_objective: string | null
          architecture_version_id: string
          created_at: string
          description: string | null
          display_settings: NonNullable<Json>
          execution_type: string
          id: string
          input_format: Json | null
          line_id: string | null
          node_code: string
          node_name: string
          node_type: string
          order_index: number
          output_format: Json | null
          parent_node_id: string | null
          path_id: string | null
          philosophy: string | null
          short_name: string | null
          stage_id: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          ai_instructions?: string | null
          ai_objective?: string | null
          architecture_version_id: string
          created_at?: string
          description?: string | null
          display_settings?: NonNullable<Json>
          execution_type?: string
          id?: string
          input_format?: Json | null
          line_id?: string | null
          node_code: string
          node_name: string
          node_type?: string
          order_index?: number
          output_format?: Json | null
          parent_node_id?: string | null
          path_id?: string | null
          philosophy?: string | null
          short_name?: string | null
          stage_id: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          ai_instructions?: string | null
          ai_objective?: string | null
          architecture_version_id?: string
          created_at?: string
          description?: string | null
          display_settings?: NonNullable<Json>
          execution_type?: string
          id?: string
          input_format?: Json | null
          line_id?: string | null
          node_code?: string
          node_name?: string
          node_type?: string
          order_index?: number
          output_format?: Json | null
          parent_node_id?: string | null
          path_id?: string | null
          philosophy?: string | null
          short_name?: string | null
          stage_id?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_nodes_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_nodes_line_id_fkey"
            columns: ["line_id"]
            isOneToOne: false
            referencedRelation: "architecture_lines"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_nodes_parent_node_id_fkey"
            columns: ["parent_node_id"]
            isOneToOne: false
            referencedRelation: "architecture_nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_nodes_path_id_fkey"
            columns: ["path_id"]
            isOneToOne: false
            referencedRelation: "architecture_paths"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_nodes_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "architecture_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_nodes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_paths: {
        Row: {
          architecture_version_id: string
          created_at: string
          description: string | null
          id: string
          order_index: number
          path_code: string
          path_name: string
          philosophy: string | null
          stage_id: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          created_at?: string
          description?: string | null
          id?: string
          order_index?: number
          path_code: string
          path_name: string
          philosophy?: string | null
          stage_id: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          architecture_version_id?: string
          created_at?: string
          description?: string | null
          id?: string
          order_index?: number
          path_code?: string
          path_name?: string
          philosophy?: string | null
          stage_id?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_paths_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_paths_stage_id_fkey"
            columns: ["stage_id"]
            isOneToOne: false
            referencedRelation: "architecture_stages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_paths_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_stages: {
        Row: {
          architecture_version_id: string
          created_at: string
          description: string | null
          display_settings: NonNullable<Json>
          id: string
          order_index: number
          philosophy: string | null
          stage_code: string
          stage_name: string
          status: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          architecture_version_id: string
          created_at?: string
          description?: string | null
          display_settings?: NonNullable<Json>
          id?: string
          order_index?: number
          philosophy?: string | null
          stage_code: string
          stage_name: string
          status?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          architecture_version_id?: string
          created_at?: string
          description?: string | null
          display_settings?: NonNullable<Json>
          id?: string
          order_index?: number
          philosophy?: string | null
          stage_code?: string
          stage_name?: string
          status?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_stages_architecture_version_id_fkey"
            columns: ["architecture_version_id"]
            isOneToOne: false
            referencedRelation: "architecture_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "architecture_stages_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      architecture_versions: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_locked: boolean
          name: string
          status: string
          updated_at: string
          version_number: number
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_locked?: boolean
          name: string
          status?: string
          updated_at?: string
          version_number?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_locked?: boolean
          name?: string
          status?: string
          updated_at?: string
          version_number?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "architecture_versions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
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
          details: NonNullable<Json>
          id: string
          system: Database["public"]["Enums"]["business_system"] | null
          target: string | null
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          system?: Database["public"]["Enums"]["business_system"] | null
          target?: string | null
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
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
          details: NonNullable<Json>
          id: string
          target: string | null
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          target?: string | null
          workspace_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
          ai_settings: NonNullable<Json>
          attributes: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          ai_settings?: NonNullable<Json>
          attributes?: NonNullable<Json>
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
          ai_settings?: NonNullable<Json>
          attributes?: NonNullable<Json>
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
          comment_auto_reply_enabled: boolean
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
        ComputedFields: never
        Insert: {
          channel: Database["public"]["Enums"]["channel_kind"]
          comment_auto_reply_enabled?: boolean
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
          comment_auto_reply_enabled?: boolean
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
        ComputedFields: never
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
          payload: NonNullable<Json>
          processed_at: string | null
          received_at: string
          status: string
          workspace_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          channel: Database["public"]["Enums"]["channel_kind"]
          delivery_id: string
          error?: string | null
          event: string
          id?: string
          next_attempt_at?: string
          payload: NonNullable<Json>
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
          payload?: NonNullable<Json>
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
          details: NonNullable<Json>
          event: string
          id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          conversation_id: string
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          actor_id?: string | null
          conversation_id?: string
          created_at?: string
          details?: NonNullable<Json>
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
      conversations: {
        Row: {
          channel: Database["public"]["Enums"]["channel_kind"]
          created_at: string
          customer_id: string | null
          id: string
          item_id: string | null
          last_message_at: string | null
          order_id: string | null
          status: Database["public"]["Enums"]["conversation_status"]
          subject: string | null
          system: Database["public"]["Enums"]["business_system"]
          unread_count: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          channel?: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id?: string | null
          id?: string
          item_id?: string | null
          last_message_at?: string | null
          order_id?: string | null
          status?: Database["public"]["Enums"]["conversation_status"]
          subject?: string | null
          system: Database["public"]["Enums"]["business_system"]
          unread_count?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["channel_kind"]
          created_at?: string
          customer_id?: string | null
          id?: string
          item_id?: string | null
          last_message_at?: string | null
          order_id?: string | null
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
        ComputedFields: never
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
          name: string
          notes: string | null
          phone: string | null
          status: Database["public"]["Enums"]["record_status"]
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          email?: string | null
          governorate?: string | null
          id?: string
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      guidance_cards: {
        Row: {
          activation: NonNullable<Json>
          active: boolean
          card_type: string
          content: string
          created_at: string
          created_by: string | null
          id: string
          priority: number
          product_id: string | null
          prompt_id: string | null
          scope: string
          section: string | null
          source_reference: string | null
          target_capability: string
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          activation?: NonNullable<Json>
          active?: boolean
          card_type: string
          content: string
          created_at?: string
          created_by?: string | null
          id?: string
          priority?: number
          product_id?: string | null
          prompt_id?: string | null
          scope: string
          section?: string | null
          source_reference?: string | null
          target_capability: string
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          activation?: NonNullable<Json>
          active?: boolean
          card_type?: string
          content?: string
          created_at?: string
          created_by?: string | null
          id?: string
          priority?: number
          product_id?: string | null
          prompt_id?: string | null
          scope?: string
          section?: string | null
          source_reference?: string | null
          target_capability?: string
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guidance_cards_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_cards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "catalog_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_cards_prompt_id_fkey"
            columns: ["prompt_id"]
            isOneToOne: false
            referencedRelation: "guidance_prompts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_cards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      guidance_prompts: {
        Row: {
          created_at: string
          created_by: string | null
          error_message: string | null
          id: string
          source_text: string
          status: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          error_message?: string | null
          id?: string
          source_text: string
          status?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          error_message?: string | null
          id?: string
          source_text?: string
          status?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guidance_prompts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guidance_prompts_workspace_id_fkey"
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
          changes: NonNullable<Json>
          created_at: string
          entity: string
          id: string
          item_id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          changes?: NonNullable<Json>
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
          changes?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
          attributes: NonNullable<Json>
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
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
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
          attributes?: NonNullable<Json>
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
      manual_outbox: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          attachments: NonNullable<Json>
          body: string
          conversation_id: string
          created_at: string
          created_by: string | null
          id: string
          message_id: string | null
          sent_at: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          attachments?: NonNullable<Json>
          body?: string
          conversation_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          message_id?: string | null
          sent_at?: string | null
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          attachments?: NonNullable<Json>
          body?: string
          conversation_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          message_id?: string | null
          sent_at?: string | null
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
      messages: {
        Row: {
          attachments: NonNullable<Json>
          author_id: string | null
          body: string
          conversation_id: string
          created_at: string
          direction: Database["public"]["Enums"]["message_direction"]
          external_id: string | null
          id: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          body: string
          conversation_id: string
          created_at?: string
          direction: Database["public"]["Enums"]["message_direction"]
          external_id?: string | null
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          workspace_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          author_id?: string | null
          body?: string
          conversation_id?: string
          created_at?: string
          direction?: Database["public"]["Enums"]["message_direction"]
          external_id?: string | null
          id?: string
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
          details: NonNullable<Json>
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
      oauth_audit_events: {
        Row: {
          actor_user_id: string | null
          app_id: string
          created_at: string
          direction: string
          event_type: string
          id: string
          metadata: NonNullable<Json>
          owner_user_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          actor_user_id?: string | null
          app_id: string
          created_at?: string
          direction: string
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          owner_user_id: string
          workspace_id: string
        }
        Update: {
          actor_user_id?: string | null
          app_id?: string
          created_at?: string
          direction?: string
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          owner_user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_audit_events_actor_user_id_fkey"
            columns: ["actor_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_audit_events_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_audit_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_authorization_codes: {
        Row: {
          app_id: string
          client_id: string
          code_challenge: string
          code_challenge_method: string
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          owner_user_id: string
          redirect_uri: string
          scopes: NonNullable<Json>
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          client_id: string
          code_challenge: string
          code_challenge_method?: string
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          owner_user_id: string
          redirect_uri: string
          scopes?: NonNullable<Json>
          workspace_id: string
        }
        Update: {
          app_id?: string
          client_id?: string
          code_challenge?: string
          code_challenge_method?: string
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          owner_user_id?: string
          redirect_uri?: string
          scopes?: NonNullable<Json>
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_authorization_codes_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_authorization_codes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_client_states: {
        Row: {
          app_id: string
          code_verifier_ciphertext: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          owner_user_id: string
          redirect_uri: string
          scopes: NonNullable<Json>
          state_hash: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          code_verifier_ciphertext: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          owner_user_id: string
          redirect_uri: string
          scopes?: NonNullable<Json>
          state_hash: string
          workspace_id: string
        }
        Update: {
          app_id?: string
          code_verifier_ciphertext?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          owner_user_id?: string
          redirect_uri?: string
          scopes?: NonNullable<Json>
          state_hash?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_client_states_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_client_states_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_connection_secrets: {
        Row: {
          access_token_ciphertext: string | null
          client_secret_ciphertext: string | null
          connection_id: string
          owner_user_id: string
          refresh_token_ciphertext: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          access_token_ciphertext?: string | null
          client_secret_ciphertext?: string | null
          connection_id: string
          owner_user_id: string
          refresh_token_ciphertext?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          access_token_ciphertext?: string | null
          client_secret_ciphertext?: string | null
          connection_id?: string
          owner_user_id?: string
          refresh_token_ciphertext?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_connection_secrets_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: true
            referencedRelation: "oauth_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_connection_secrets_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_connection_secrets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_connections: {
        Row: {
          app_id: string
          authorization_url: string | null
          client_id: string | null
          connected_at: string | null
          created_at: string
          direction: string
          external_account_ref: string | null
          grant_types: string[]
          id: string
          issuer_url: string | null
          last_refreshed_at: string | null
          metadata_url: string | null
          owner_user_id: string
          pkce_method: string
          provider_name: string | null
          response_types: string[]
          revocation_url: string | null
          revoked_at: string | null
          scopes: NonNullable<Json>
          status: string
          token_endpoint_auth_method: string | null
          token_expires_at: string | null
          token_url: string | null
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          app_id: string
          authorization_url?: string | null
          client_id?: string | null
          connected_at?: string | null
          created_at?: string
          direction: string
          external_account_ref?: string | null
          grant_types?: string[]
          id?: string
          issuer_url?: string | null
          last_refreshed_at?: string | null
          metadata_url?: string | null
          owner_user_id: string
          pkce_method?: string
          provider_name?: string | null
          response_types?: string[]
          revocation_url?: string | null
          revoked_at?: string | null
          scopes?: NonNullable<Json>
          status?: string
          token_endpoint_auth_method?: string | null
          token_expires_at?: string | null
          token_url?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          app_id?: string
          authorization_url?: string | null
          client_id?: string | null
          connected_at?: string | null
          created_at?: string
          direction?: string
          external_account_ref?: string | null
          grant_types?: string[]
          id?: string
          issuer_url?: string | null
          last_refreshed_at?: string | null
          metadata_url?: string | null
          owner_user_id?: string
          pkce_method?: string
          provider_name?: string | null
          response_types?: string[]
          revocation_url?: string | null
          revoked_at?: string | null
          scopes?: NonNullable<Json>
          status?: string
          token_endpoint_auth_method?: string | null
          token_expires_at?: string | null
          token_url?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_connections_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_partner_provider_secrets: {
        Row: {
          client_secret_ciphertext: string | null
          created_at: string
          provider_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          client_secret_ciphertext?: string | null
          created_at?: string
          provider_id: string
          updated_at?: string
        }
        Update: {
          client_secret_ciphertext?: string | null
          created_at?: string
          provider_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_partner_provider_secrets_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: true
            referencedRelation: "oauth_partner_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_partner_providers: {
        Row: {
          allowed_scopes: string[]
          app_id: string
          authorization_url: string | null
          base_url: string | null
          created_at: string
          created_by: string | null
          description: string
          icon_url: string | null
          id: string
          inbound_enabled: boolean
          is_active: boolean
          metadata_url: string | null
          name: string
          outbound_client_id: string | null
          outbound_enabled: boolean
          revocation_url: string | null
          token_endpoint_auth_method: string
          token_url: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_scopes?: string[]
          app_id: string
          authorization_url?: string | null
          base_url?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          icon_url?: string | null
          id?: string
          inbound_enabled?: boolean
          is_active?: boolean
          metadata_url?: string | null
          name: string
          outbound_client_id?: string | null
          outbound_enabled?: boolean
          revocation_url?: string | null
          token_endpoint_auth_method?: string
          token_url?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowed_scopes?: string[]
          app_id?: string
          authorization_url?: string | null
          base_url?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          icon_url?: string | null
          id?: string
          inbound_enabled?: boolean
          is_active?: boolean
          metadata_url?: string | null
          name?: string
          outbound_client_id?: string | null
          outbound_enabled?: boolean
          revocation_url?: string | null
          token_endpoint_auth_method?: string
          token_url?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "oauth_partner_providers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_partner_providers_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_server_clients: {
        Row: {
          allowed_scopes: string[]
          app_id: string
          client_id: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          is_active: boolean
          is_public: boolean
          last_secret_rotated_at: string | null
          name: string
          redirect_uris: string[]
          secret_ciphertext: string | null
          secret_hash: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowed_scopes: string[]
          app_id: string
          client_id: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          is_active?: boolean
          is_public?: boolean
          last_secret_rotated_at?: string | null
          name: string
          redirect_uris: string[]
          secret_ciphertext?: string | null
          secret_hash?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowed_scopes?: string[]
          app_id?: string
          client_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          is_active?: boolean
          is_public?: boolean
          last_secret_rotated_at?: string | null
          name?: string
          redirect_uris?: string[]
          secret_ciphertext?: string | null
          secret_hash?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "oauth_server_clients_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_server_clients_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      oauth_server_tokens: {
        Row: {
          access_expires_at: string
          access_token_hash: string
          app_id: string
          client_id: string
          connection_id: string
          created_at: string
          id: string
          last_used_at: string | null
          owner_user_id: string
          refresh_expires_at: string
          refresh_token_hash: string
          revoked_at: string | null
          rotated_at: string | null
          scopes: NonNullable<Json>
          source_code_id: string | null
          token_family_id: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          access_expires_at: string
          access_token_hash: string
          app_id: string
          client_id: string
          connection_id: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          owner_user_id: string
          refresh_expires_at: string
          refresh_token_hash: string
          revoked_at?: string | null
          rotated_at?: string | null
          scopes?: NonNullable<Json>
          source_code_id?: string | null
          token_family_id?: string
          workspace_id: string
        }
        Update: {
          access_expires_at?: string
          access_token_hash?: string
          app_id?: string
          client_id?: string
          connection_id?: string
          created_at?: string
          id?: string
          last_used_at?: string | null
          owner_user_id?: string
          refresh_expires_at?: string
          refresh_token_hash?: string
          revoked_at?: string | null
          rotated_at?: string | null
          scopes?: NonNullable<Json>
          source_code_id?: string | null
          token_family_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "oauth_server_tokens_connection_id_fkey"
            columns: ["connection_id"]
            isOneToOne: false
            referencedRelation: "oauth_connections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_server_tokens_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_server_tokens_source_code_id_fkey"
            columns: ["source_code_id"]
            isOneToOne: false
            referencedRelation: "oauth_authorization_codes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "oauth_server_tokens_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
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
        ComputedFields: never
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
        ComputedFields: never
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
          discount_amount: number
          id: string
          is_active: boolean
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
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          created_at?: string
          currency?: string
          customer_id?: string | null
          discount_amount?: number
          id?: string
          is_active?: boolean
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
          discount_amount?: number
          id?: string
          is_active?: boolean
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
          manual_reply_id: string
          max_attempts: number
          next_attempt_at: string
          status: string
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          channel: Database["public"]["Enums"]["channel_kind"]
          conversation_id: string
          created_at?: string
          external_message_id?: string | null
          id?: string
          idempotency_key: string
          last_error?: string | null
          manual_reply_id: string
          max_attempts?: number
          next_attempt_at?: string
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
          manual_reply_id?: string
          max_attempts?: number
          next_attempt_at?: string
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
            columns: ["manual_reply_id"]
            isOneToOne: true
            referencedRelation: "manual_outbox"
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
        ComputedFields: never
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
      profiles: {
        Row: {
          active_system: Database["public"]["Enums"]["business_system"]
          active_workspace_id: string | null
          avatar_path: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active_system?: Database["public"]["Enums"]["business_system"]
          active_workspace_id?: string | null
          avatar_path?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          active_system?: Database["public"]["Enums"]["business_system"]
          active_workspace_id?: string | null
          avatar_path?: string | null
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
        ComputedFields: never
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
        ComputedFields: never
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
      runtime_order_drafts: {
        Row: {
          conversation_id: string
          created_at: string
          draft: NonNullable<Json>
          order_id: string | null
          revision: number
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          draft?: NonNullable<Json>
          order_id?: string | null
          revision?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          conversation_id?: string
          created_at?: string
          draft?: NonNullable<Json>
          order_id?: string | null
          revision?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "runtime_order_drafts_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runtime_order_drafts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "runtime_order_drafts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_offers: {
        Row: {
          active: boolean
          created_at: string
          details: string
          discount_percent: number | null
          id: string
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          details?: string
          discount_percent?: number | null
          id?: string
          system: Database["public"]["Enums"]["business_system"]
          title: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          details?: string
          discount_percent?: number | null
          id?: string
          system?: Database["public"]["Enums"]["business_system"]
          title?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_offers_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_regions: {
        Row: {
          created_at: string
          id: string
          name: string
          price: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          price: number
          system: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          price?: number
          system?: Database["public"]["Enums"]["business_system"]
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipping_regions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      store_policies: {
        Row: {
          created_at: string
          delivery: string
          exchange: string
          inspection: string
          other: string
          returns: string
          shipping: string
          system: Database["public"]["Enums"]["business_system"]
          tone: string
          updated_at: string
          workspace_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery?: string
          exchange?: string
          inspection?: string
          other?: string
          returns?: string
          shipping?: string
          system: Database["public"]["Enums"]["business_system"]
          tone?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          delivery?: string
          exchange?: string
          inspection?: string
          other?: string
          returns?: string
          shipping?: string
          system?: Database["public"]["Enums"]["business_system"]
          tone?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_policies_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        ComputedFields: never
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
        Args: Record<PropertyKey, never>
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
      close_idle_conversations: {
        Args: Record<PropertyKey, never>
        Returns: number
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
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_workspace_member: {
        Args: { _user: string; _ws: string }
        Returns: boolean
      }
      manage_runtime_order: {
        Args: {
          _action: string
          _conversation: string
          _draft: Json
          _offer?: string
          _patch?: Json
          _region?: string
          _ws: string
        }
        Returns: Json
      }
      oauth_encryption_key_ready: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      oauth_ensure_encryption_key: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      oauth_get_encryption_key: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      pricing_cron_status: { Args: Record<PropertyKey, never>; Returns: Json }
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
      release_stale_ai_holds: { Args: { _limit?: number }; Returns: number }
      revoke_workspace_support: {
        Args: { _reason: string; _ws: string }
        Returns: undefined
      }
      save_runtime_order: {
        Args: {
          _complete: boolean
          _conversation: string
          _draft: Json
          _region?: string
          _revision: number
          _version?: string
          _ws: string
        }
        Returns: Json
      }
      set_active_workspace: { Args: { _ws: string }; Returns: undefined }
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
