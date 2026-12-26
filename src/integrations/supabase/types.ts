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
      account_deletions: {
        Row: {
          applications: number | null
          auth_removed_at: string | null
          city: string | null
          hires: number | null
          kind: string | null
          profile_status: string | null
          reason: string | null
          reason_code: string | null
          requested_at: string
          signed_up_at: string | null
          state: string | null
          user_id: string
          worked: number | null
        }
        ComputedFields: never
        Insert: {
          applications?: number | null
          auth_removed_at?: string | null
          city?: string | null
          hires?: number | null
          kind?: string | null
          profile_status?: string | null
          reason?: string | null
          reason_code?: string | null
          requested_at?: string
          signed_up_at?: string | null
          state?: string | null
          user_id: string
          worked?: number | null
        }
        Update: {
          applications?: number | null
          auth_removed_at?: string | null
          city?: string | null
          hires?: number | null
          kind?: string | null
          profile_status?: string | null
          reason?: string | null
          reason_code?: string | null
          requested_at?: string
          signed_up_at?: string | null
          state?: string | null
          user_id?: string
          worked?: number | null
        }
        Relationships: []
      }
      applications: {
        Row: {
          created_at: string
          distance_km: number | null
          filled_notified_at: string | null
          here_at: string | null
          here_km: number | null
          id: string
          job_id: string
          job_role_id: string | null
          message: string | null
          professional_id: string
          status: Database["public"]["Enums"]["application_status"]
          travel_city: string | null
          travel_committed_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          distance_km?: number | null
          filled_notified_at?: string | null
          here_at?: string | null
          here_km?: number | null
          id?: string
          job_id: string
          job_role_id?: string | null
          message?: string | null
          professional_id: string
          status?: Database["public"]["Enums"]["application_status"]
          travel_city?: string | null
          travel_committed_at?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          distance_km?: number | null
          filled_notified_at?: string | null
          here_at?: string | null
          here_km?: number | null
          id?: string
          job_id?: string
          job_role_id?: string | null
          message?: string | null
          professional_id?: string
          status?: Database["public"]["Enums"]["application_status"]
          travel_city?: string | null
          travel_committed_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "applications_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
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
          entity: string
          entity_id: string | null
          id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity: string
          entity_id?: string | null
          id?: never
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity?: string
          entity_id?: string | null
          id?: never
        }
        Relationships: []
      }
      availability: {
        Row: {
          available: boolean
          created_at: string
          day: string | null
          id: string
          professional_id: string
          weekday: number | null
        }
        ComputedFields: never
        Insert: {
          available: boolean
          created_at?: string
          day?: string | null
          id?: string
          professional_id?: string
          weekday?: number | null
        }
        Update: {
          available?: boolean
          created_at?: string
          day?: string | null
          id?: string
          professional_id?: string
          weekday?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "availability_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_usage_alerts: {
        Row: {
          company_id: string
          created_at: string
          level: number
          period_start: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          level: number
          period_start: string
        }
        Update: {
          company_id?: string
          created_at?: string
          level?: number
          period_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_usage_alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_usage_alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_bonuses: {
        Row: {
          amount: number
          booking_id: string
          company_id: string
          created_at: string
          created_by: string
          note: string | null
          pct: number | null
          sales_amount: number | null
          source: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          company_id: string
          created_at?: string
          created_by?: string
          note?: string | null
          pct?: number | null
          sales_amount?: number | null
          source?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          booking_id?: string
          company_id?: string
          created_at?: string
          created_by?: string
          note?: string | null
          pct?: number | null
          sales_amount?: number | null
          source?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_bonuses_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_bonuses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_bonuses_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_days: {
        Row: {
          arrived_at: string | null
          auto_checkout: boolean
          booking_id: string
          checked_in_at: string | null
          checked_out_at: string | null
          checkins: NonNullable<Json>
          day_no: number
          ends_at: string
          exit_fee_waived: boolean
          exit_outcome: string | null
          late_minutes: number | null
          starts_at: string
          stored_at: string
        }
        ComputedFields: never
        Insert: {
          arrived_at?: string | null
          auto_checkout?: boolean
          booking_id: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          checkins?: NonNullable<Json>
          day_no: number
          ends_at: string
          exit_fee_waived?: boolean
          exit_outcome?: string | null
          late_minutes?: number | null
          starts_at: string
          stored_at?: string
        }
        Update: {
          arrived_at?: string | null
          auto_checkout?: boolean
          booking_id?: string
          checked_in_at?: string | null
          checked_out_at?: string | null
          checkins?: NonNullable<Json>
          day_no?: number
          ends_at?: string
          exit_fee_waived?: boolean
          exit_outcome?: string | null
          late_minutes?: number | null
          starts_at?: string
          stored_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_days_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_kit: {
        Row: {
          amount: number | null
          booking_id: string
          delivered_at: string
          delivered_by: string | null
          id: string
          item_id: string
          note: string | null
          received_at: string | null
          return_note: string | null
          returned_amount: number | null
          returned_at: string | null
          returned_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          booking_id: string
          delivered_at?: string
          delivered_by?: string | null
          id?: string
          item_id: string
          note?: string | null
          received_at?: string | null
          return_note?: string | null
          returned_amount?: number | null
          returned_at?: string | null
          returned_by?: string | null
        }
        Update: {
          amount?: number | null
          booking_id?: string
          delivered_at?: string
          delivered_by?: string | null
          id?: string
          item_id?: string
          note?: string | null
          received_at?: string | null
          return_note?: string | null
          returned_amount?: number | null
          returned_at?: string | null
          returned_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_kit_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_kit_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "job_kit_items"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_sales: {
        Row: {
          amount: number
          booking_id: string
          set_at: string
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          set_at?: string
          set_by?: string | null
        }
        Update: {
          amount?: number
          booking_id?: string
          set_at?: string
          set_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_sales_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          application_id: string
          arrived_at: string | null
          auto_checkout: boolean
          cancel_reason: string | null
          cancelled_at: string | null
          checked_in_at: string | null
          checked_out_at: string | null
          closed_at: string | null
          commission_pct: number | null
          company_id: string
          confirm_deadline: string | null
          confirm_last_call_at: string | null
          confirm_reminded_at: string | null
          confirmed_at: string | null
          created_at: string
          day_ends_at: string | null
          day_no: number | null
          ends_at: string
          entry_code: string | null
          exit_confirmed_at: string | null
          exit_fee_waived: boolean
          exit_note: string | null
          exit_outcome: string | null
          exit_set_at: string | null
          exit_set_by: string | null
          fee_warned_at: string | null
          id: string
          job_id: string
          job_role_id: string | null
          late_cancellation: boolean
          late_notified_at: string | null
          leave_request_note: string | null
          leave_requested_at: string | null
          no_show_at: string | null
          pay_amount: number | null
          professional_id: string
          review_notified_at: string | null
          role_label: string | null
          starts_at: string
          status: Database["public"]["Enums"]["booking_status"]
          training_reminded_at: string | null
          updated_at: string
          review_opens_at: string | null
        }
        ComputedFields: "review_opens_at"
        Insert: {
          application_id: string
          arrived_at?: string | null
          auto_checkout?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_in_at?: string | null
          checked_out_at?: string | null
          closed_at?: string | null
          commission_pct?: number | null
          company_id: string
          confirm_deadline?: string | null
          confirm_last_call_at?: string | null
          confirm_reminded_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          day_ends_at?: string | null
          day_no?: number | null
          ends_at: string
          entry_code?: string | null
          exit_confirmed_at?: string | null
          exit_fee_waived?: boolean
          exit_note?: string | null
          exit_outcome?: string | null
          exit_set_at?: string | null
          exit_set_by?: string | null
          fee_warned_at?: string | null
          id?: string
          job_id: string
          job_role_id?: string | null
          late_cancellation?: boolean
          late_notified_at?: string | null
          leave_request_note?: string | null
          leave_requested_at?: string | null
          no_show_at?: string | null
          pay_amount?: number | null
          professional_id: string
          review_notified_at?: string | null
          role_label?: string | null
          starts_at: string
          status?: Database["public"]["Enums"]["booking_status"]
          training_reminded_at?: string | null
          updated_at?: string
        }
        Update: {
          application_id?: string
          arrived_at?: string | null
          auto_checkout?: boolean
          cancel_reason?: string | null
          cancelled_at?: string | null
          checked_in_at?: string | null
          checked_out_at?: string | null
          closed_at?: string | null
          commission_pct?: number | null
          company_id?: string
          confirm_deadline?: string | null
          confirm_last_call_at?: string | null
          confirm_reminded_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          day_ends_at?: string | null
          day_no?: number | null
          ends_at?: string
          entry_code?: string | null
          exit_confirmed_at?: string | null
          exit_fee_waived?: boolean
          exit_note?: string | null
          exit_outcome?: string | null
          exit_set_at?: string | null
          exit_set_by?: string | null
          fee_warned_at?: string | null
          id?: string
          job_id?: string
          job_role_id?: string | null
          late_cancellation?: boolean
          late_notified_at?: string | null
          leave_request_note?: string | null
          leave_requested_at?: string | null
          no_show_at?: string | null
          pay_amount?: number | null
          professional_id?: string
          review_notified_at?: string | null
          role_label?: string | null
          starts_at?: string
          status?: Database["public"]["Enums"]["booking_status"]
          training_reminded_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_recipients: {
        Row: {
          campaign_id: string
          opened_at: string | null
          professional_id: string
          shared_at: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          opened_at?: string | null
          professional_id: string
          shared_at?: string | null
        }
        Update: {
          campaign_id?: string
          opened_at?: string | null
          professional_id?: string
          shared_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_recipients_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      campaigns: {
        Row: {
          body: string
          category_id: string | null
          city: string
          created_at: string
          created_by: string
          id: string
          job_ids: string[]
          only_worked: boolean
          radius_km: number | null
          sent_count: number
          state: string
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          category_id?: string | null
          city: string
          created_at?: string
          created_by: string
          id?: string
          job_ids?: string[]
          only_worked?: boolean
          radius_km?: number | null
          sent_count?: number
          state: string
          title: string
        }
        Update: {
          body?: string
          category_id?: string | null
          city?: string
          created_at?: string
          created_by?: string
          id?: string
          job_ids?: string[]
          only_worked?: boolean
          radius_km?: number | null
          sent_count?: number
          state?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaigns_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "professional_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      category_requests: {
        Row: {
          category_id: string | null
          company_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          job_id: string | null
          name: string
          name_key: string
          reason: string | null
          requested_by: string
          status: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          company_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          job_id?: string | null
          name: string
          name_key: string
          reason?: string | null
          requested_by: string
          status?: string
        }
        Update: {
          category_id?: string | null
          company_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          job_id?: string | null
          name?: string
          name_key?: string
          reason?: string | null
          requested_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_requests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "professional_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_requests_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      checkins: {
        Row: {
          at: string
          booking_id: string
          created_at: string
          distance_m: number | null
          document_type: string | null
          id: string
          kind: string
          lat: number | null
          lng: number | null
          method: string
          reason: string | null
          validated_by: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          booking_id: string
          created_at?: string
          distance_m?: number | null
          document_type?: string | null
          id?: string
          kind: string
          lat?: number | null
          lng?: number | null
          method: string
          reason?: string | null
          validated_by?: string | null
        }
        Update: {
          at?: string
          booking_id?: string
          created_at?: string
          distance_m?: number | null
          document_type?: string | null
          id?: string
          kind?: string
          lat?: number | null
          lng?: number | null
          method?: string
          reason?: string | null
          validated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "checkins_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          address_complement: string | null
          address_district: string | null
          address_line: string | null
          address_number: string | null
          approval: string
          approval_note: string | null
          blocked: boolean
          blocked_reason: string | null
          city: string | null
          created_at: string
          description: string | null
          document: string | null
          id: string
          logo_url: string | null
          name: string
          owner_id: string | null
          pay_requires_exit: boolean
          phone: string | null
          postal_code: string | null
          publish_trusted: boolean
          reviewed_at: string | null
          reviewed_by: string | null
          seller_id: string | null
          state: string | null
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_complement?: string | null
          address_district?: string | null
          address_line?: string | null
          address_number?: string | null
          approval?: string
          approval_note?: string | null
          blocked?: boolean
          blocked_reason?: string | null
          city?: string | null
          created_at?: string
          description?: string | null
          document?: string | null
          id?: string
          logo_url?: string | null
          name: string
          owner_id?: string | null
          pay_requires_exit?: boolean
          phone?: string | null
          postal_code?: string | null
          publish_trusted?: boolean
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id?: string | null
          state?: string | null
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          address_complement?: string | null
          address_district?: string | null
          address_line?: string | null
          address_number?: string | null
          approval?: string
          approval_note?: string | null
          blocked?: boolean
          blocked_reason?: string | null
          city?: string | null
          created_at?: string
          description?: string | null
          document?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string | null
          pay_requires_exit?: boolean
          phone?: string | null
          postal_code?: string | null
          publish_trusted?: boolean
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id?: string | null
          state?: string | null
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "companies_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "companies_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_billing: {
        Row: {
          billing_blocked: boolean
          company_id: string
          credits: number
          custom_events: number | null
          custom_extra: number | null
          custom_price: number | null
          due_day: number
          locked_until: string | null
          plan_id: string
          started_at: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          billing_blocked?: boolean
          company_id: string
          credits?: number
          custom_events?: number | null
          custom_extra?: number | null
          custom_price?: number | null
          due_day?: number
          locked_until?: string | null
          plan_id: string
          started_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          billing_blocked?: boolean
          company_id?: string
          credits?: number
          custom_events?: number | null
          custom_extra?: number | null
          custom_price?: number | null
          due_day?: number
          locked_until?: string | null
          plan_id?: string
          started_at?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_billing_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_billing_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_billing_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      company_blocked_professionals: {
        Row: {
          company_id: string
          created_at: string
          created_by: string
          professional_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          created_by: string
          professional_id: string
          reason?: string | null
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string
          professional_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_blocked_professionals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_blocked_professionals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_blocked_professionals_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_credit_alerts: {
        Row: {
          company_id: string
          low_at: string | null
          out_at: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          low_at?: string | null
          out_at?: string | null
        }
        Update: {
          company_id?: string
          low_at?: string | null
          out_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_credit_alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_alerts_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_credit_lots: {
        Row: {
          absorbed: number
          activated_at: string | null
          company_id: string
          created_at: string
          expires_at: string | null
          id: string
          note: string | null
          package_id: string | null
          payment_id: string | null
          people: number
          remaining: number
          source: string
          status: string
          unit_price: number
          warned_expiry_at: string | null
        }
        ComputedFields: never
        Insert: {
          absorbed?: number
          activated_at?: string | null
          company_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          note?: string | null
          package_id?: string | null
          payment_id?: string | null
          people: number
          remaining: number
          source: string
          status?: string
          unit_price?: number
          warned_expiry_at?: string | null
        }
        Update: {
          absorbed?: number
          activated_at?: string | null
          company_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          note?: string | null
          package_id?: string | null
          payment_id?: string | null
          people?: number
          remaining?: number
          source?: string
          status?: string
          unit_price?: number
          warned_expiry_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_credit_lots_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_lots_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_lots_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "person_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_lots_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      company_credit_usage: {
        Row: {
          booking_id: string
          charge_id: string | null
          company_id: string
          job_id: string
          lot_id: string | null
          unit_price: number
          used_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          charge_id?: string | null
          company_id: string
          job_id: string
          lot_id?: string | null
          unit_price?: number
          used_at?: string
        }
        Update: {
          booking_id?: string
          charge_id?: string | null
          company_id?: string
          job_id?: string
          lot_id?: string | null
          unit_price?: number
          used_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_credit_usage_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_usage_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_usage_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_usage_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_credit_usage_lot_id_fkey"
            columns: ["lot_id"]
            isOneToOne: false
            referencedRelation: "company_credit_lots"
            referencedColumns: ["id"]
          },
        ]
      }
      company_face_access: {
        Row: {
          company_id: string
          granted_at: string
          granted_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          granted_at?: string
          granted_by?: string | null
        }
        Update: {
          company_id?: string
          granted_at?: string
          granted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_face_access_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_face_access_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_favorites: {
        Row: {
          company_id: string
          created_at: string
          note: string | null
          professional_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          note?: string | null
          professional_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          note?: string | null
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_favorites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_favorites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_favorites_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      company_fee_waivers: {
        Row: {
          company_id: string
          note: string | null
          set_at: string
          set_by: string | null
          until: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          note?: string | null
          set_at?: string
          set_by?: string | null
          until?: string | null
        }
        Update: {
          company_id?: string
          note?: string | null
          set_at?: string
          set_by?: string | null
          until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_fee_waivers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_fee_waivers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_founders: {
        Row: {
          company_id: string
          created_at: string
          created_by: string | null
          note: string | null
          until: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          created_by?: string | null
          note?: string | null
          until: string
          updated_at?: string
        }
        Update: {
          company_id?: string
          created_at?: string
          created_by?: string | null
          note?: string | null
          until?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_founders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_founders_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_guide_dismissals: {
        Row: {
          company_id: string
          dismissed_at: string
          dismissed_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          dismissed_at?: string
          dismissed_by?: string | null
        }
        Update: {
          company_id?: string
          dismissed_at?: string
          dismissed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_guide_dismissals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_guide_dismissals_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_members: {
        Row: {
          accepted_at: string | null
          company_id: string
          contact: string | null
          created_at: string
          created_by: string
          id: string
          invite_expires_at: string | null
          invite_token: string | null
          name: string
          perms: string[]
          removed_at: string | null
          scope_categories: string[] | null
          scope_jobs: string[] | null
          scope_until: string | null
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          company_id: string
          contact?: string | null
          created_at?: string
          created_by: string
          id?: string
          invite_expires_at?: string | null
          invite_token?: string | null
          name: string
          perms?: string[]
          removed_at?: string | null
          scope_categories?: string[] | null
          scope_jobs?: string[] | null
          scope_until?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          accepted_at?: string | null
          company_id?: string
          contact?: string | null
          created_at?: string
          created_by?: string
          id?: string
          invite_expires_at?: string | null
          invite_token?: string | null
          name?: string
          perms?: string[]
          removed_at?: string | null
          scope_categories?: string[] | null
          scope_jobs?: string[] | null
          scope_until?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_members_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_owner_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          company_id: string
          created_at: string
          created_by: string
          expires_at: string
          owner_contact: string | null
          owner_name: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_id: string
          created_at?: string
          created_by: string
          expires_at?: string
          owner_contact?: string | null
          owner_name?: string | null
          token: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          expires_at?: string
          owner_contact?: string | null
          owner_name?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_owner_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_owner_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_plan_requests: {
        Row: {
          company_id: string
          plan_id: string
          requested_at: string
          requested_by: string | null
        }
        ComputedFields: never
        Insert: {
          company_id: string
          plan_id: string
          requested_at?: string
          requested_by?: string | null
        }
        Update: {
          company_id?: string
          plan_id?: string
          requested_at?: string
          requested_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "company_plan_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_plan_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_plan_requests_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "plans"
            referencedColumns: ["id"]
          },
        ]
      }
      company_rating_access: {
        Row: {
          company_id: string
          granted_at: string
          granted_by: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          granted_at?: string
          granted_by: string
        }
        Update: {
          company_id?: string
          granted_at?: string
          granted_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_rating_access_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_rating_access_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_size_answers: {
        Row: {
          answered_at: string
          answered_by: string | null
          business: string | null
          company_id: string
          events_per_month: number
          people_per_event: number
        }
        ComputedFields: never
        Insert: {
          answered_at?: string
          answered_by?: string | null
          business?: string | null
          company_id: string
          events_per_month: number
          people_per_event: number
        }
        Update: {
          answered_at?: string
          answered_by?: string | null
          business?: string | null
          company_id?: string
          events_per_month?: number
          people_per_event?: number
        }
        Relationships: [
          {
            foreignKeyName: "company_size_answers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_size_answers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: true
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      company_team_members: {
        Row: {
          position: number
          professional_id: string
          role_label: string
          team_id: string
        }
        ComputedFields: never
        Insert: {
          position?: number
          professional_id: string
          role_label: string
          team_id: string
        }
        Update: {
          position?: number
          professional_id?: string
          role_label?: string
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_team_members_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "company_teams"
            referencedColumns: ["id"]
          },
        ]
      }
      company_teams: {
        Row: {
          company_id: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_teams_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "company_teams_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      consents: {
        Row: {
          accepted: boolean
          accepted_at: string
          id: string
          item: string
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          accepted: boolean
          accepted_at?: string
          id?: string
          item: string
          user_id?: string
          version: string
        }
        Update: {
          accepted?: boolean
          accepted_at?: string
          id?: string
          item?: string
          user_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "consents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      event_revenues: {
        Row: {
          amount: number
          company_id: string
          created_at: string
          description: string
          id: string
          job_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          company_id: string
          created_at?: string
          description: string
          id?: string
          job_id: string
        }
        Update: {
          amount?: number
          company_id?: string
          created_at?: string
          description?: string
          id?: string
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_revenues_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_revenues_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_revenues_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      face_templates: {
        Row: {
          consent_at: string
          created_at: string
          descriptor: number[]
          model: string
          professional_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          consent_at: string
          created_at?: string
          descriptor: number[]
          model?: string
          professional_id: string
          updated_at?: string
        }
        Update: {
          consent_at?: string
          created_at?: string
          descriptor?: number[]
          model?: string
          professional_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "face_templates_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gate_face_matches: {
        Row: {
          at: string
          booking_id: string | null
          distance: number | null
          id: string
          job_id: string
          matched_by: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          at?: string
          booking_id?: string | null
          distance?: number | null
          id?: string
          job_id: string
          matched_by: string
          used_at?: string | null
        }
        Update: {
          at?: string
          booking_id?: string | null
          distance?: number | null
          id?: string
          job_id?: string
          matched_by?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gate_face_matches_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gate_face_matches_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      girajob_partners: {
        Row: {
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      girajob_team_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          access: string
          cancelled_at: string | null
          created_at: string
          created_by: string
          email: string
          expires_at: string
          id: string
          name: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          access: string
          cancelled_at?: string | null
          created_at?: string
          created_by: string
          email: string
          expires_at?: string
          id?: string
          name?: string | null
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          access?: string
          cancelled_at?: string | null
          created_at?: string
          created_by?: string
          email?: string
          expires_at?: string
          id?: string
          name?: string | null
          token?: string
        }
        Relationships: []
      }
      identity_checks: {
        Row: {
          checked_at: string
          professional_id: string
          selfie_doc_distance: number | null
          server_checked_at: string | null
          server_distance: number | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          professional_id: string
          selfie_doc_distance?: number | null
          server_checked_at?: string | null
          server_distance?: number | null
        }
        Update: {
          checked_at?: string
          professional_id?: string
          selfie_doc_distance?: number | null
          server_checked_at?: string | null
          server_distance?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "identity_checks_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          against: string
          booking_id: string
          company_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision: string | null
          decision_note: string | null
          id: string
          job_id: string
          kind: string
          opened_by: string
          professional_id: string
          replied_at: string | null
          reply: string | null
          reply_deadline: string | null
          report: string
          status: string
          suspend_days: number | null
        }
        ComputedFields: never
        Insert: {
          against: string
          booking_id: string
          company_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_note?: string | null
          id?: string
          job_id: string
          kind: string
          opened_by: string
          professional_id: string
          replied_at?: string | null
          reply?: string | null
          reply_deadline?: string | null
          report: string
          status?: string
          suspend_days?: number | null
        }
        Update: {
          against?: string
          booking_id?: string
          company_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_note?: string | null
          id?: string
          job_id?: string
          kind?: string
          opened_by?: string
          professional_id?: string
          replied_at?: string | null
          reply?: string | null
          reply_deadline?: string | null
          report?: string
          status?: string
          suspend_days?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "incidents_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_analytics_events: {
        Row: {
          actor_id: string
          created_at: string
          event_date: string
          event_type: string
          id: number
          job_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          event_date?: string
          event_type: string
          id?: never
          job_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          event_date?: string
          event_type?: string
          id?: never
          job_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_analytics_events_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_checkin_points: {
        Row: {
          checkin_lat: number
          checkin_lng: number
          job_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          checkin_lat: number
          checkin_lng: number
          job_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          checkin_lat?: number
          checkin_lng?: number
          job_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_checkin_points_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_days: {
        Row: {
          day_no: number
          ends_at: string
          job_id: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          day_no: number
          ends_at: string
          job_id: string
          starts_at: string
        }
        Update: {
          day_no?: number
          ends_at?: string
          job_id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_days_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_invites: {
        Row: {
          company_id: string
          created_at: string
          id: string
          invited_by: string | null
          job_id: string
          job_role_id: string
          professional_id: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          created_at?: string
          id?: string
          invited_by?: string | null
          job_id: string
          job_role_id: string
          professional_id: string
        }
        Update: {
          company_id?: string
          created_at?: string
          id?: string
          invited_by?: string | null
          job_id?: string
          job_role_id?: string
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_invites_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_invites_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_invites_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_invites_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_kit_items: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          job_id: string
          job_role_id: string
          kind: string
          label: string
          position: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          job_id: string
          job_role_id: string
          kind?: string
          label: string
          position?: number
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          job_id?: string
          job_role_id?: string
          kind?: string
          label?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_kit_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_kit_items_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_messages: {
        Row: {
          body: string
          booking_id: string | null
          company_id: string
          created_at: string
          id: string
          job_id: string
          kind: string
          place: string | null
          priority: string
          professional_id: string
          read_at: string | null
          reminded_at: string | null
          responded_at: string | null
          response: string | null
          response_note: string | null
          sender_id: string | null
          sender_name: string | null
          team_message_id: string | null
          whatsapp_sent_at: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          booking_id?: string | null
          company_id: string
          created_at?: string
          id?: string
          job_id: string
          kind?: string
          place?: string | null
          priority?: string
          professional_id: string
          read_at?: string | null
          reminded_at?: string | null
          responded_at?: string | null
          response?: string | null
          response_note?: string | null
          sender_id?: string | null
          sender_name?: string | null
          team_message_id?: string | null
          whatsapp_sent_at?: string | null
        }
        Update: {
          body?: string
          booking_id?: string | null
          company_id?: string
          created_at?: string
          id?: string
          job_id?: string
          kind?: string
          place?: string | null
          priority?: string
          professional_id?: string
          read_at?: string | null
          reminded_at?: string | null
          responded_at?: string | null
          response?: string | null
          response_note?: string | null
          sender_id?: string | null
          sender_name?: string | null
          team_message_id?: string | null
          whatsapp_sent_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_messages_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_messages_team_message_id_fkey"
            columns: ["team_message_id"]
            isOneToOne: false
            referencedRelation: "job_team_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      job_role_days: {
        Row: {
          day_no: number
          ends_at: string
          job_role_id: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          day_no: number
          ends_at: string
          job_role_id: string
          starts_at: string
        }
        Update: {
          day_no?: number
          ends_at?: string
          job_role_id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_role_days_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      job_roles: {
        Row: {
          category_id: string | null
          closes_register: boolean
          commission_pct: number | null
          created_at: string
          entry_time: string | null
          id: string
          job_id: string
          label: string
          pay_amount: number
          positions: number
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          closes_register?: boolean
          commission_pct?: number | null
          created_at?: string
          entry_time?: string | null
          id?: string
          job_id: string
          label: string
          pay_amount?: number
          positions?: number
        }
        Update: {
          category_id?: string | null
          closes_register?: boolean
          commission_pct?: number | null
          created_at?: string
          entry_time?: string | null
          id?: string
          job_id?: string
          label?: string
          pay_amount?: number
          positions?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_roles_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "professional_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_roles_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_series: {
        Row: {
          active: boolean
          auto_publish: boolean
          company_id: string
          created_at: string
          end_time: string
          id: string
          invite_team_id: string | null
          start_time: string
          template_job_id: string
          until: string | null
          weekdays: number[]
          weeks: number | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          auto_publish?: boolean
          company_id: string
          created_at?: string
          end_time: string
          id?: string
          invite_team_id?: string | null
          start_time: string
          template_job_id: string
          until?: string | null
          weekdays: number[]
          weeks?: number | null
        }
        Update: {
          active?: boolean
          auto_publish?: boolean
          company_id?: string
          created_at?: string
          end_time?: string
          id?: string
          invite_team_id?: string | null
          start_time?: string
          template_job_id?: string
          until?: string | null
          weekdays?: number[]
          weeks?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "job_series_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_series_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_series_invite_team_id_fkey"
            columns: ["invite_team_id"]
            isOneToOne: false
            referencedRelation: "company_teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_series_template_job_id_fkey"
            columns: ["template_job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_series_dates: {
        Row: {
          created_at: string
          day: string
          job_id: string | null
          series_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day: string
          job_id?: string | null
          series_id: string
        }
        Update: {
          created_at?: string
          day?: string
          job_id?: string | null
          series_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_series_dates_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_series_dates_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "job_series"
            referencedColumns: ["id"]
          },
        ]
      }
      job_team_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          job_id: string
          place: string | null
          priority: string
          recipients: number
          role_ids: string[] | null
          sender_id: string
          target: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          job_id: string
          place?: string | null
          priority?: string
          recipients?: number
          role_ids?: string[] | null
          sender_id: string
          target: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          job_id?: string
          place?: string | null
          priority?: string
          recipients?: number
          role_ids?: string[] | null
          sender_id?: string
          target?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_team_messages_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_time_changes: {
        Row: {
          changed_by: string | null
          created_at: string
          id: string
          job_id: string
          new_ends: string | null
          new_starts: string
          old_ends: string | null
          old_starts: string
          role_label: string | null
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: string
          job_id: string
          new_ends?: string | null
          new_starts: string
          old_ends?: string | null
          old_starts: string
          role_label?: string | null
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: string
          job_id?: string
          new_ends?: string | null
          new_starts?: string
          old_ends?: string | null
          old_starts?: string
          role_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_time_changes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          address: string | null
          announced_at: string | null
          application_deadline: string | null
          approval: string
          approval_note: string | null
          approx_lat: number | null
          approx_lng: number | null
          banner_url: string | null
          benefits: string | null
          billing_counted_at: string | null
          billing_source: string | null
          cancel_note: string | null
          cancelled_at: string | null
          category_id: string | null
          checkin_methods: string[]
          checkin_radius_m: number
          city: string
          company_id: string
          created_at: string
          created_by: string
          description: string
          ends_at: string
          gate_validation: boolean
          id: string
          is_demo: boolean
          pay_amount: number
          payer: string
          positions: number
          published_at: string | null
          register_methods: string[]
          requirements: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          series_id: string | null
          starts_at: string
          state: string
          status: Database["public"]["Enums"]["job_status"]
          submitted_at: string | null
          title: string
          updated_at: string
          venue_name: string
          company_display_info: {
            id: string | null
            logo_url: string | null
            name: string | null
          } | null
        }
        ComputedFields: "company_display_info"
        Insert: {
          address?: string | null
          announced_at?: string | null
          application_deadline?: string | null
          approval?: string
          approval_note?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          banner_url?: string | null
          benefits?: string | null
          billing_counted_at?: string | null
          billing_source?: string | null
          cancel_note?: string | null
          cancelled_at?: string | null
          category_id?: string | null
          checkin_methods?: string[]
          checkin_radius_m?: number
          city: string
          company_id: string
          created_at?: string
          created_by?: string
          description?: string
          ends_at: string
          gate_validation?: boolean
          id?: string
          is_demo?: boolean
          pay_amount: number
          payer?: string
          positions?: number
          published_at?: string | null
          register_methods?: string[]
          requirements?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          series_id?: string | null
          starts_at: string
          state: string
          status?: Database["public"]["Enums"]["job_status"]
          submitted_at?: string | null
          title: string
          updated_at?: string
          venue_name?: string
        }
        Update: {
          address?: string | null
          announced_at?: string | null
          application_deadline?: string | null
          approval?: string
          approval_note?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          banner_url?: string | null
          benefits?: string | null
          billing_counted_at?: string | null
          billing_source?: string | null
          cancel_note?: string | null
          cancelled_at?: string | null
          category_id?: string | null
          checkin_methods?: string[]
          checkin_radius_m?: number
          city?: string
          company_id?: string
          created_at?: string
          created_by?: string
          description?: string
          ends_at?: string
          gate_validation?: boolean
          id?: string
          is_demo?: boolean
          pay_amount?: number
          payer?: string
          positions?: number
          published_at?: string | null
          register_methods?: string[]
          requirements?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          series_id?: string | null
          starts_at?: string
          state?: string
          status?: Database["public"]["Enums"]["job_status"]
          submitted_at?: string | null
          title?: string
          updated_at?: string
          venue_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "jobs_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "professional_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "job_series"
            referencedColumns: ["id"]
          },
        ]
      }
      mp_charges: {
        Row: {
          amount: number
          company_id: string | null
          created_at: string
          created_by: string
          description: string
          error: string | null
          expires_at: string | null
          id: string
          method: string
          mp_order_id: string | null
          mp_status: string | null
          paid_amount: number | null
          paid_at: string | null
          payment_ids: string[]
          professional_id: string | null
          purpose: string
          qr_base64: string | null
          qr_code: string | null
          status: string
          ticket_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          company_id?: string | null
          created_at?: string
          created_by: string
          description: string
          error?: string | null
          expires_at?: string | null
          id?: string
          method?: string
          mp_order_id?: string | null
          mp_status?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          payment_ids: string[]
          professional_id?: string | null
          purpose: string
          qr_base64?: string | null
          qr_code?: string | null
          status?: string
          ticket_url?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number
          company_id?: string | null
          created_at?: string
          created_by?: string
          description?: string
          error?: string | null
          expires_at?: string | null
          id?: string
          method?: string
          mp_order_id?: string | null
          mp_status?: string | null
          paid_amount?: number | null
          paid_at?: string | null
          payment_ids?: string[]
          professional_id?: string | null
          purpose?: string
          qr_base64?: string | null
          qr_code?: string | null
          status?: string
          ticket_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mp_charges_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mp_charges_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          channel: string
          error: string | null
          id: string
          notification_id: string
          provider_events: NonNullable<Json>
          provider_message_id: string | null
          provider_status: string | null
          provider_status_at: string | null
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          error?: string | null
          id?: string
          notification_id: string
          provider_events?: NonNullable<Json>
          provider_message_id?: string | null
          provider_status?: string | null
          provider_status_at?: string | null
          sent_at?: string
          status: string
        }
        Update: {
          channel?: string
          error?: string | null
          id?: string
          notification_id?: string
          provider_events?: NonNullable<Json>
          provider_message_id?: string | null
          provider_status?: string | null
          provider_status_at?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_delivery_credentials: {
        Row: {
          expires_at: string
          notification_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          expires_at?: string
          notification_id: string
          token?: string
        }
        Update: {
          expires_at?: string
          notification_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_delivery_credentials_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: true
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          kind: string
          push: boolean
          updated_at: string
          user_id: string
          whatsapp: boolean
        }
        ComputedFields: never
        Insert: {
          kind: string
          push?: boolean
          updated_at?: string
          user_id?: string
          whatsapp?: boolean
        }
        Update: {
          kind?: string
          push?: boolean
          updated_at?: string
          user_id?: string
          whatsapp?: boolean
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          data: NonNullable<Json>
          dispatched_at: string | null
          email: boolean
          id: string
          kind: string | null
          link: string | null
          read_at: string | null
          title: string
          urgent: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          created_at?: string
          data?: NonNullable<Json>
          dispatched_at?: string | null
          email?: boolean
          id?: string
          kind?: string | null
          link?: string | null
          read_at?: string | null
          title: string
          urgent?: boolean
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          data?: NonNullable<Json>
          dispatched_at?: string | null
          email?: boolean
          id?: string
          kind?: string | null
          link?: string | null
          read_at?: string | null
          title?: string
          urgent?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_followups: {
        Row: {
          admin_alerted_at: string | null
          company_reminded_at: string | null
          company_stage: number
          job_id: string
          last_nudge_at: string | null
          last_nudge_by: string | null
          nudges: number
        }
        ComputedFields: never
        Insert: {
          admin_alerted_at?: string | null
          company_reminded_at?: string | null
          company_stage?: number
          job_id: string
          last_nudge_at?: string | null
          last_nudge_by?: string | null
          nudges?: number
        }
        Update: {
          admin_alerted_at?: string | null
          company_reminded_at?: string | null
          company_stage?: number
          job_id?: string
          last_nudge_at?: string | null
          last_nudge_by?: string | null
          nudges?: number
        }
        Relationships: [
          {
            foreignKeyName: "payment_followups_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_messages: {
        Row: {
          author_id: string
          body: string | null
          created_at: string
          file_path: string | null
          id: string
          kind: string
          payment_id: string
          side: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          kind: string
          payment_id: string
          side: string
        }
        Update: {
          author_id?: string
          body?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          kind?: string
          payment_id?: string
          side?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_messages_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          booking_id: string | null
          company_id: string
          contractor_fee_amount: number
          created_at: string
          description: string | null
          dispute_status: string | null
          due_date: string | null
          fee_amount: number
          gross_amount: number
          id: string
          idempotency_key: string | null
          job_id: string | null
          kind: string
          method: string | null
          net_amount: number
          not_received_at: string | null
          not_received_note: string | null
          paid_at: string | null
          paid_by: string | null
          paid_marked_at: string | null
          paid_method: string | null
          paid_note: string | null
          paid_pix_key: string | null
          period_start: string | null
          pro_fee_amount: number
          pro_fee_settled_at: string | null
          pro_fee_settled_by: string | null
          provider: string | null
          provider_ref: string | null
          quantity: number | null
          reconciled_at: string | null
          reminded_at: string | null
          reported_at: string | null
          status: string
          subscription_id: string | null
          total_charge: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          company_id: string
          contractor_fee_amount?: number
          created_at?: string
          description?: string | null
          dispute_status?: string | null
          due_date?: string | null
          fee_amount?: number
          gross_amount?: number
          id?: string
          idempotency_key?: string | null
          job_id?: string | null
          kind: string
          method?: string | null
          net_amount?: number
          not_received_at?: string | null
          not_received_note?: string | null
          paid_at?: string | null
          paid_by?: string | null
          paid_marked_at?: string | null
          paid_method?: string | null
          paid_note?: string | null
          paid_pix_key?: string | null
          period_start?: string | null
          pro_fee_amount?: number
          pro_fee_settled_at?: string | null
          pro_fee_settled_by?: string | null
          provider?: string | null
          provider_ref?: string | null
          quantity?: number | null
          reconciled_at?: string | null
          reminded_at?: string | null
          reported_at?: string | null
          status?: string
          subscription_id?: string | null
          total_charge?: number
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          company_id?: string
          contractor_fee_amount?: number
          created_at?: string
          description?: string | null
          dispute_status?: string | null
          due_date?: string | null
          fee_amount?: number
          gross_amount?: number
          id?: string
          idempotency_key?: string | null
          job_id?: string | null
          kind?: string
          method?: string | null
          net_amount?: number
          not_received_at?: string | null
          not_received_note?: string | null
          paid_at?: string | null
          paid_by?: string | null
          paid_marked_at?: string | null
          paid_method?: string | null
          paid_note?: string | null
          paid_pix_key?: string | null
          period_start?: string | null
          pro_fee_amount?: number
          pro_fee_settled_at?: string | null
          pro_fee_settled_by?: string | null
          provider?: string | null
          provider_ref?: string | null
          quantity?: number | null
          reconciled_at?: string | null
          reminded_at?: string | null
          reported_at?: string | null
          status?: string
          subscription_id?: string | null
          total_charge?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      person_extra_charges: {
        Row: {
          company_id: string
          job_id: string
          leftover: number
          package_id: string | null
          payment_id: string
          people: number
        }
        ComputedFields: never
        Insert: {
          company_id: string
          job_id: string
          leftover?: number
          package_id?: string | null
          payment_id: string
          people: number
        }
        Update: {
          company_id?: string
          job_id?: string
          leftover?: number
          package_id?: string | null
          payment_id?: string
          people?: number
        }
        Relationships: [
          {
            foreignKeyName: "person_extra_charges_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "person_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_extra_charges_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      person_packages: {
        Row: {
          active: boolean
          archived_at: string | null
          created_at: string
          founders_only: boolean
          id: string
          name: string
          people: number
          price: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          archived_at?: string | null
          created_at?: string
          founders_only?: boolean
          id?: string
          name: string
          people: number
          price: number
        }
        Update: {
          active?: boolean
          archived_at?: string | null
          created_at?: string
          founders_only?: boolean
          id?: string
          name?: string
          people?: number
          price?: number
        }
        Relationships: []
      }
      plan_event_checks: {
        Row: {
          checked_at: string
          job_id: string
          payment_id: string | null
        }
        ComputedFields: never
        Insert: {
          checked_at?: string
          job_id: string
          payment_id?: string | null
        }
        Update: {
          checked_at?: string
          job_id?: string
          payment_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "plan_event_checks_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: true
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_event_checks_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      plans: {
        Row: {
          active: boolean
          archived_at: string | null
          created_at: string
          description: string | null
          events_per_month: number | null
          extra_event_price: number | null
          id: string
          kind: string
          min_months: number
          name: string
          price: number
          public: boolean
          unit: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          archived_at?: string | null
          created_at?: string
          description?: string | null
          events_per_month?: number | null
          extra_event_price?: number | null
          id?: string
          kind: string
          min_months?: number
          name: string
          price?: number
          public?: boolean
          unit?: string
        }
        Update: {
          active?: boolean
          archived_at?: string | null
          created_at?: string
          description?: string | null
          events_per_month?: number | null
          extra_event_price?: number | null
          id?: string
          kind?: string
          min_months?: number
          name?: string
          price?: number
          public?: boolean
          unit?: string
        }
        Relationships: []
      }
      platform_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      price_catalog: {
        Row: {
          active: boolean
          amount: number
          company_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount: number
          company_id: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          amount?: number
          company_id?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_catalog_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_catalog_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      pro_rewards: {
        Row: {
          amount: number | null
          created_at: string
          created_by: string
          id: string
          kind: string
          note: string | null
          professional_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          created_at?: string
          created_by: string
          id?: string
          kind: string
          note?: string | null
          professional_id: string
          title: string
        }
        Update: {
          amount?: number | null
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          note?: string | null
          professional_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "pro_rewards_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_auto_approvals: {
        Row: {
          approved_at: string
          checked_at: string | null
          checked_by: string | null
          distance: number | null
          professional_id: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string
          checked_at?: string | null
          checked_by?: string | null
          distance?: number | null
          professional_id: string
        }
        Update: {
          approved_at?: string
          checked_at?: string | null
          checked_by?: string | null
          distance?: number | null
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_auto_approvals_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_categories: {
        Row: {
          active: boolean
          created_at: string
          icon: string | null
          id: string
          name: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          icon?: string | null
          id?: string
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          icon?: string | null
          id?: string
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      professional_categories_map: {
        Row: {
          category_id: string
          created_at: string
          professional_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          professional_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_categories_map_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "professional_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_categories_map_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      professional_suspensions: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          incident_id: string | null
          professional_id: string
          reason: string | null
          until: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          incident_id?: string | null
          professional_id: string
          reason?: string | null
          until: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          incident_id?: string | null
          professional_id?: string
          reason?: string | null
          until?: string
        }
        Relationships: [
          {
            foreignKeyName: "professional_suspensions_incident_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "incidents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "professional_suspensions_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_type: Database["public"]["Enums"]["app_role"] | null
          address_line: string | null
          approx_lat: number | null
          approx_lng: number | null
          avatar_url: string | null
          bio: string | null
          birth_date: string | null
          city: string | null
          cpf: string | null
          created_at: string
          deleted_at: string | null
          email_notices: boolean
          experience_years: number | null
          full_name: string | null
          id: string
          max_distance_km: number | null
          onboarding_step: number
          phone: string | null
          pix_key: string | null
          pix_key_type: string | null
          postal_code: string | null
          referral_code: string | null
          referred_at: string | null
          referred_by: string | null
          skills: string[]
          state: string | null
          status: Database["public"]["Enums"]["profile_status"]
          terms_accepted_at: string | null
          updated_at: string
          verification_provider: string | null
          verification_ref: string | null
          whatsapp_opt_in: boolean
          whatsapp_opt_in_at: string | null
        }
        ComputedFields: never
        Insert: {
          account_type?: Database["public"]["Enums"]["app_role"] | null
          address_line?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          city?: string | null
          cpf?: string | null
          created_at?: string
          deleted_at?: string | null
          email_notices?: boolean
          experience_years?: number | null
          full_name?: string | null
          id: string
          max_distance_km?: number | null
          onboarding_step?: number
          phone?: string | null
          pix_key?: string | null
          pix_key_type?: string | null
          postal_code?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by?: string | null
          skills?: string[]
          state?: string | null
          status?: Database["public"]["Enums"]["profile_status"]
          terms_accepted_at?: string | null
          updated_at?: string
          verification_provider?: string | null
          verification_ref?: string | null
          whatsapp_opt_in?: boolean
          whatsapp_opt_in_at?: string | null
        }
        Update: {
          account_type?: Database["public"]["Enums"]["app_role"] | null
          address_line?: string | null
          approx_lat?: number | null
          approx_lng?: number | null
          avatar_url?: string | null
          bio?: string | null
          birth_date?: string | null
          city?: string | null
          cpf?: string | null
          created_at?: string
          deleted_at?: string | null
          email_notices?: boolean
          experience_years?: number | null
          full_name?: string | null
          id?: string
          max_distance_km?: number | null
          onboarding_step?: number
          phone?: string | null
          pix_key?: string | null
          pix_key_type?: string | null
          postal_code?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by?: string | null
          skills?: string[]
          state?: string | null
          status?: Database["public"]["Enums"]["profile_status"]
          terms_accepted_at?: string | null
          updated_at?: string
          verification_provider?: string | null
          verification_ref?: string | null
          whatsapp_opt_in?: boolean
          whatsapp_opt_in_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_agent?: string | null
          user_id?: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      register_closings: {
        Row: {
          amounts: NonNullable<Json>
          answer_note: string | null
          answered_at: string | null
          booking_id: string
          cash_counted: number | null
          cash_sales: number
          change_given: number
          closed_at: string
          closed_by: string | null
          day_no: number
          difference: number | null
          id: string
          job_id: string
          note: string | null
          status: string
          total: number
        }
        ComputedFields: never
        Insert: {
          amounts: NonNullable<Json>
          answer_note?: string | null
          answered_at?: string | null
          booking_id: string
          cash_counted?: number | null
          cash_sales?: number
          change_given?: number
          closed_at?: string
          closed_by?: string | null
          day_no?: number
          difference?: number | null
          id?: string
          job_id: string
          note?: string | null
          status?: string
          total: number
        }
        Update: {
          amounts?: NonNullable<Json>
          answer_note?: string | null
          answered_at?: string | null
          booking_id?: string
          cash_counted?: number | null
          cash_sales?: number
          change_given?: number
          closed_at?: string
          closed_by?: string | null
          day_no?: number
          difference?: number | null
          id?: string
          job_id?: string
          note?: string | null
          status?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "register_closings_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "register_closings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          booking_id: string
          comment: string | null
          created_at: string
          id: string
          rating: number
          reviewee_id: string
          reviewer_id: string
          tags: string[]
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          comment?: string | null
          created_at?: string
          id?: string
          rating: number
          reviewee_id: string
          reviewer_id?: string
          tags?: string[]
        }
        Update: {
          booking_id?: string
          comment?: string | null
          created_at?: string
          id?: string
          rating?: number
          reviewee_id?: string
          reviewer_id?: string
          tags?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_code_links: {
        Row: {
          code_key: string
          company_id: string
          professional_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code_key: string
          company_id: string
          professional_id: string
          updated_at?: string
        }
        Update: {
          code_key?: string
          company_id?: string
          professional_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_code_links_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_code_links_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_code_links_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_hours: {
        Row: {
          amount: number
          hour: number
          import_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          hour: number
          import_id: string
        }
        Update: {
          amount?: number
          hour?: number
          import_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_hours_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "sales_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_imports: {
        Row: {
          company_id: string
          confirmed_at: string | null
          created_at: string
          created_by: string
          file_name: string
          has_hours: boolean
          id: string
          job_id: string
          source_format: string
        }
        ComputedFields: never
        Insert: {
          company_id: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string
          file_name: string
          has_hours?: boolean
          id?: string
          job_id: string
          source_format: string
        }
        Update: {
          company_id?: string
          confirmed_at?: string | null
          created_at?: string
          created_by?: string
          file_name?: string
          has_hours?: boolean
          id?: string
          job_id?: string
          source_format?: string
        }
        Relationships: [
          {
            foreignKeyName: "sales_imports_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_imports_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_imports_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_lines: {
        Row: {
          booking_id: string | null
          cash: number
          code: string | null
          credit: number
          debit: number
          id: string
          ignored: boolean
          import_id: string
          label: string
          matched_by: string | null
          other: number
          pix: number
          position: number
          total: number
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          cash?: number
          code?: string | null
          credit?: number
          debit?: number
          id?: string
          ignored?: boolean
          import_id: string
          label: string
          matched_by?: string | null
          other?: number
          pix?: number
          position: number
          total: number
        }
        Update: {
          booking_id?: string | null
          cash?: number
          code?: string | null
          credit?: number
          debit?: number
          id?: string
          ignored?: boolean
          import_id?: string
          label?: string
          matched_by?: string | null
          other?: number
          pix?: number
          position?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "sales_lines_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_lines_import_id_fkey"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "sales_imports"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_commissions: {
        Row: {
          amount: number
          base_amount: number
          company_id: string | null
          created_at: string
          earned_at: string
          id: string
          kind: string
          payment_id: string
          payout_id: string | null
          pct: number
          professional_id: string | null
          seller_id: string
          withdrawal_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          base_amount: number
          company_id?: string | null
          created_at?: string
          earned_at: string
          id?: string
          kind: string
          payment_id: string
          payout_id?: string | null
          pct: number
          professional_id?: string | null
          seller_id: string
          withdrawal_id?: string | null
        }
        Update: {
          amount?: number
          base_amount?: number
          company_id?: string | null
          created_at?: string
          earned_at?: string
          id?: string
          kind?: string
          payment_id?: string
          payout_id?: string | null
          pct?: number
          professional_id?: string | null
          seller_id?: string
          withdrawal_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seller_commissions_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_commissions_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "seller_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_commissions_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_commissions_withdrawal_id_fkey"
            columns: ["withdrawal_id"]
            isOneToOne: false
            referencedRelation: "seller_withdrawals"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          company_pct: number | null
          created_at: string
          created_by: string
          expires_at: string
          months: number | null
          name: string | null
          pro_fee_pct: number | null
          token: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_pct?: number | null
          created_at?: string
          created_by: string
          expires_at?: string
          months?: number | null
          name?: string | null
          pro_fee_pct?: number | null
          token: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          company_pct?: number | null
          created_at?: string
          created_by?: string
          expires_at?: string
          months?: number | null
          name?: string | null
          pro_fee_pct?: number | null
          token?: string
        }
        Relationships: []
      }
      seller_payouts: {
        Row: {
          amount: number
          id: string
          note: string | null
          paid_at: string
          paid_by: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id?: string
          note?: string | null
          paid_at?: string
          paid_by: string
          seller_id: string
        }
        Update: {
          amount?: number
          id?: string
          note?: string | null
          paid_at?: string
          paid_by?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_payouts_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_settings: {
        Row: {
          active: boolean
          company_pct: number
          document: string | null
          full_name: string | null
          months: number | null
          phone: string | null
          pix_key: string | null
          pro_fee_pct: number
          profile_done_at: string | null
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          company_pct?: number
          document?: string | null
          full_name?: string | null
          months?: number | null
          phone?: string | null
          pix_key?: string | null
          pro_fee_pct?: number
          profile_done_at?: string | null
          seller_id: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          company_pct?: number
          document?: string | null
          full_name?: string | null
          months?: number | null
          phone?: string | null
          pix_key?: string | null
          pro_fee_pct?: number
          profile_done_at?: string | null
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_settings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_withdrawals: {
        Row: {
          amount: number
          decided_at: string | null
          decided_by: string | null
          id: string
          invoice_number: string | null
          invoice_path: string | null
          payout_id: string | null
          pix_key: string
          reason: string | null
          requested_at: string
          seller_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          payout_id?: string | null
          pix_key: string
          reason?: string | null
          requested_at?: string
          seller_id: string
          status?: string
        }
        Update: {
          amount?: number
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          invoice_number?: string | null
          invoice_path?: string | null
          payout_id?: string | null
          pix_key?: string
          reason?: string | null
          requested_at?: string
          seller_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_withdrawals_payout_id_fkey"
            columns: ["payout_id"]
            isOneToOne: false
            referencedRelation: "seller_payouts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_withdrawals_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_qr_tokens: {
        Row: {
          booking_id: string
          created_at: string
          expires_at: string
          id: string
          last_scanned_at: string | null
          scanned_by: string | null
          token: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          expires_at: string
          id?: string
          last_scanned_at?: string | null
          scanned_by?: string | null
          token?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          last_scanned_at?: string | null
          scanned_by?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_qr_tokens_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      signup_reminders: {
        Row: {
          kind: string
          last_at: string | null
          sent: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          last_at?: string | null
          sent?: number
          user_id: string
        }
        Update: {
          kind?: string
          last_at?: string | null
          sent?: number
          user_id?: string
        }
        Relationships: []
      }
      status_history: {
        Row: {
          changed_by: string | null
          created_at: string
          entity: string
          entity_id: string
          from_status: string | null
          id: number
          to_status: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          entity: string
          entity_id: string
          from_status?: string | null
          id?: never
          to_status: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          entity?: string
          entity_id?: string
          from_status?: string | null
          id?: never
          to_status?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          amount: number
          company_id: string
          created_at: string
          current_period_end: string | null
          id: string
          plan: string
          provider: string | null
          provider_ref: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          company_id: string
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan: string
          provider?: string | null
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          company_id?: string
          created_at?: string
          current_period_end?: string | null
          id?: string
          plan?: string
          provider?: string | null
          provider_ref?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
        ]
      }
      substitute_call_invites: {
        Row: {
          answer: string | null
          answered_at: string | null
          booking_id: string | null
          call_id: string
          invited_at: string
          professional_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          booking_id?: string | null
          call_id: string
          invited_at?: string
          professional_id: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          booking_id?: string | null
          call_id?: string
          invited_at?: string
          professional_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "substitute_call_invites_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitute_call_invites_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "substitute_calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitute_call_invites_professional_id_fkey"
            columns: ["professional_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      substitute_calls: {
        Row: {
          announced: number
          arrive_by: string
          closed_at: string | null
          company_id: string
          created_at: string
          created_by: string
          direct: boolean
          filled: number
          id: string
          job_id: string
          job_role_id: string | null
          link_token: string | null
          note: string | null
          spots: number
        }
        ComputedFields: never
        Insert: {
          announced?: number
          arrive_by: string
          closed_at?: string | null
          company_id: string
          created_at?: string
          created_by: string
          direct?: boolean
          filled?: number
          id?: string
          job_id: string
          job_role_id?: string | null
          link_token?: string | null
          note?: string | null
          spots: number
        }
        Update: {
          announced?: number
          arrive_by?: string
          closed_at?: string | null
          company_id?: string
          created_at?: string
          created_by?: string
          direct?: boolean
          filled?: number
          id?: string
          job_id?: string
          job_role_id?: string | null
          link_token?: string | null
          note?: string | null
          spots?: number
        }
        Relationships: [
          {
            foreignKeyName: "substitute_calls_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitute_calls_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitute_calls_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "substitute_calls_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_messages: {
        Row: {
          author_id: string
          body: string | null
          created_at: string
          file_path: string | null
          from_girajob: boolean
          id: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          body?: string | null
          created_at?: string
          file_path?: string | null
          from_girajob?: boolean
          id?: string
          request_id: string
        }
        Update: {
          author_id?: string
          body?: string | null
          created_at?: string
          file_path?: string | null
          from_girajob?: boolean
          id?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_messages_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "support_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      support_requests: {
        Row: {
          company_id: string | null
          created_at: string
          id: string
          status: string
          topic: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          company_id?: string | null
          created_at?: string
          id?: string
          status?: string
          topic: string
          updated_at?: string
          user_id: string
        }
        Update: {
          company_id?: string | null
          created_at?: string
          id?: string
          status?: string
          topic?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_requests_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "support_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      training_materials: {
        Row: {
          archived: boolean
          categories: string[]
          company_id: string
          created_at: string
          created_by: string
          description: string | null
          file_path: string | null
          id: string
          job_id: string | null
          kind: string
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          categories?: string[]
          company_id: string
          created_at?: string
          created_by: string
          description?: string | null
          file_path?: string | null
          id?: string
          job_id?: string | null
          kind: string
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          archived?: boolean
          categories?: string[]
          company_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          file_path?: string | null
          id?: string
          job_id?: string | null
          kind?: string
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_materials_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_materials_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "company_display_info"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_materials_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      training_progress: {
        Row: {
          acknowledged_at: string | null
          booking_id: string
          material_id: string
          opened_at: string | null
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          booking_id: string
          material_id: string
          opened_at?: string | null
        }
        Update: {
          acknowledged_at?: string | null
          booking_id?: string
          material_id?: string
          opened_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_progress_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_progress_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "training_materials"
            referencedColumns: ["id"]
          },
        ]
      }
      training_questions: {
        Row: {
          answer: string | null
          answered_at: string | null
          answered_by: string | null
          asked_at: string
          booking_id: string
          id: string
          material_id: string
          question: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          answered_by?: string | null
          asked_at?: string
          booking_id: string
          id?: string
          material_id: string
          question: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          answered_by?: string | null
          asked_at?: string
          booking_id?: string
          id?: string
          material_id?: string
          question?: string
        }
        Relationships: [
          {
            foreignKeyName: "training_questions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_questions_material_id_fkey"
            columns: ["material_id"]
            isOneToOne: false
            referencedRelation: "training_materials"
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
      waitlist: {
        Row: {
          application_id: string
          called_at: string | null
          created_at: string
          expires_at: string | null
          id: string
          job_id: string
          job_role_id: string | null
          position: number
          professional_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          called_at?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          job_id: string
          job_role_id?: string | null
          position: number
          professional_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          application_id?: string
          called_at?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          job_id?: string
          job_role_id?: string | null
          position?: number
          professional_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_job_role_id_fkey"
            columns: ["job_role_id"]
            isOneToOne: false
            referencedRelation: "job_roles"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_webhook_events: {
        Row: {
          attempts: number
          delivery_id: string
          event: string
          id: string
          last_attempt_at: string | null
          payload: NonNullable<Json>
          processed_at: string | null
          processing_error: string | null
          received_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          delivery_id: string
          event: string
          id?: string
          last_attempt_at?: string | null
          payload: NonNullable<Json>
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
        }
        Update: {
          attempts?: number
          delivery_id?: string
          event?: string
          id?: string
          last_attempt_at?: string | null
          payload?: NonNullable<Json>
          processed_at?: string | null
          processing_error?: string | null
          received_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      company_display_info: {
        Row: {
          id: string | null
          logo_url: string | null
          name: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string | null
          logo_url?: string | null
          name?: string | null
        }
        Update: {
          id?: string | null
          logo_url?: string | null
          name?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      accept_company_invite: { Args: { _token: string }; Returns: string }
      accept_girajob_invite: { Args: { _token: string }; Returns: string }
      accept_owner_invite: { Args: { _token: string }; Returns: string }
      accept_seller_invite: { Args: { _token: string }; Returns: undefined }
      accept_waitlist_call: { Args: { _waitlist: string }; Returns: string }
      account_deletion_blockers: { Args: { _user: string }; Returns: Json }
      account_deletion_done: { Args: { _user: string }; Returns: undefined }
      account_switch_blockers: { Args: { _user: string }; Returns: Json }
      add_event_revenue: {
        Args: { _amount: number; _description: string; _job: string }
        Returns: string
      }
      add_to_waitlist: { Args: { _application: string }; Returns: string }
      admin_account_deletions: {
        Args: { _from: string; _to?: string }
        Returns: Json
      }
      admin_account_switch_check: { Args: { _user: string }; Returns: Json }
      admin_auto_approval_setting: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      admin_auto_approved_professionals: {
        Args: Record<PropertyKey, never>
        Returns: {
          approved_at: string
          avatar_url: string
          bio: string
          birth_date: string
          city: string
          cpf_end: string
          created_at: string
          email: string
          experience_years: number
          full_name: string
          functions: string[]
          phone: string
          professional_id: string
          referred_by_name: string
          state: string
          submitted_at: string
        }[]
      }
      admin_billing: {
        Args: { _status?: string }
        Returns: {
          amount: number
          company: string
          company_id: string
          description: string
          due_date: string
          id: string
          kind: string
          overdue: boolean
          paid_at: string
          plan_name: string
          reference: string
          reported_at: string
          status: string
        }[]
      }
      admin_campaign_preview: {
        Args: {
          _category?: string
          _city: string
          _only_worked?: boolean
          _radius_km?: number
          _state: string
        }
        Returns: Json
      }
      admin_campaigns: {
        Args: Record<PropertyKey, never>
        Returns: {
          applications: number
          city: string
          created_at: string
          id: string
          opened: number
          sent: number
          shared: number
          signups: number
          state: string
          title: string
        }[]
      }
      admin_cancel_billing: { Args: { _payment: string }; Returns: undefined }
      admin_cancel_seller_invite: {
        Args: { _token: string }
        Returns: undefined
      }
      admin_cancel_team_invite: {
        Args: { _invite: string }
        Returns: undefined
      }
      admin_category_requests: {
        Args: { _status?: string }
        Returns: {
          category_id: string
          company_name: string
          created_at: string
          decided_at: string
          id: string
          job_title: string
          name: string
          reason: string
          status: string
        }[]
      }
      admin_client_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          blocked: boolean
          blocked_reason: string
          city: string
          company_id: string
          company_name: string
          current_period_end: string
          last_payment_at: string
          owner_email: string
          owner_name: string
          paid_total: number
          pending_amount: number
          seller_name: string
          state: string
          subscription_plan: string
          subscription_status: string
        }[]
      }
      admin_companies_for_review: {
        Args: Record<PropertyKey, never>
        Returns: {
          address: string
          city: string
          company_id: string
          created_at: string
          description: string
          document: string
          drafts: number
          name: string
          owner_email: string
          owner_name: string
          owner_phone: string
          phone: string
          state: string
          submitted_at: string
        }[]
      }
      admin_company_face_access: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
        }[]
      }
      admin_company_owner: { Args: { _company: string }; Returns: string }
      admin_company_plans: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          credits: number
          custom: boolean
          due_day: number
          events: number
          extra_price: number
          kind: string
          locked_until: string
          plan_id: string
          plan_name: string
          price: number
          unit: string
        }[]
      }
      admin_company_ratings_access: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
        }[]
      }
      admin_company_sizes: {
        Args: { _ids: string[] }
        Returns: {
          business: string
          company_id: string
          events_per_month: number
          people_per_event: number
        }[]
      }
      admin_confirm_auto_approval: {
        Args: { _pro: string }
        Returns: undefined
      }
      admin_create_seller_invite: {
        Args: {
          _company_pct?: number
          _months?: number
          _name: string
          _pro_fee_pct?: number
        }
        Returns: string
      }
      admin_early_exits: {
        Args: { _days?: number }
        Returns: {
          booking_id: string
          company_name: string
          exit_note: string
          exit_outcome: string
          exit_set_at: string
          fee_settled: boolean
          fee_waived: boolean
          job_title: string
          pay: number
          payment_id: string
          payment_status: string
          pro_fee: number
          worker_name: string
        }[]
      }
      admin_event_process: { Args: { _days?: number }; Returns: Json }
      admin_events_board: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_feature_usage: {
        Args: { _days?: number }
        Returns: {
          companies: number
          feature: string
          last_at: string
          uses: number
        }[]
      }
      admin_fee_waivers: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          note: string
          set_at: string
          until: string
        }[]
      }
      admin_financial_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_girajob_payouts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_girajob_team: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_give_reward: {
        Args: {
          _amount?: number
          _kind: string
          _note?: string
          _pro: string
          _title: string
        }
        Returns: string
      }
      admin_grant_people: {
        Args: { _company: string; _note: string; _people: number }
        Returns: undefined
      }
      admin_home: { Args: { _from: string; _to: string }; Returns: Json }
      admin_identity_checks: {
        Args: { _ids: string[] }
        Returns: {
          checked_at: string
          professional_id: string
          selfie_doc_distance: number
        }[]
      }
      admin_incidents: {
        Args: { _status?: string }
        Returns: {
          against: string
          checked_in_at: string
          checked_out_at: string
          company_id: string
          company_incidents: number
          company_name: string
          created_at: string
          decided_at: string
          decision: string
          decision_note: string
          entry_method: string
          entry_reason: string
          id: string
          job_id: string
          job_title: string
          kind: string
          pro_compliments: number
          pro_incidents: number
          pro_jobs: number
          pro_status: string
          professional_id: string
          professional_name: string
          replied_at: string
          reply: string
          reply_deadline: string
          report: string
          starts_at: string
          status: string
          suspend_days: number
          suspended_until: string
        }[]
      }
      admin_invite_team: {
        Args: { _access: string; _email: string; _name: string }
        Returns: string
      }
      admin_job_detail: { Args: { _job: string }; Returns: Json }
      admin_job_messages: {
        Args: { _job: string }
        Returns: {
          body: string
          created_at: string
          full_name: string
          id: string
          kind: string
          place: string
          priority: string
          read_at: string
          responded_at: string
          response: string
          response_note: string
          sender_name: string
        }[]
      }
      admin_job_payment_people: {
        Args: { _job: string }
        Returns: {
          amount: number
          booking_id: string
          dispute_status: string
          entry_at: string
          name: string
          not_received_at: string
          paid_at: string
          paid_method: string
          paid_note: string
          role_label: string
          status: string
        }[]
      }
      admin_jobs_for_review: {
        Args: Record<PropertyKey, never>
        Returns: {
          banner_url: string
          city: string
          company_id: string
          company_jobs: number
          company_name: string
          description: string
          ends_at: string
          job_id: string
          pay_amount: number
          payer: string
          positions: number
          requirements: string
          roles: Json
          starts_at: string
          state: string
          submitted_at: string
          title: string
          venue_name: string
        }[]
      }
      admin_jobs_list: {
        Args: { _limit?: number; _q?: string; _when?: string }
        Returns: {
          approval: string
          banner_url: string
          city: string
          company_name: string
          ends_at: string
          entered: number
          hired: number
          id: string
          logo_url: string
          no_shows: number
          positions: number
          starts_at: string
          state: string
          status: string
          title: string
        }[]
      }
      admin_list_users: {
        Args: { _search?: string }
        Returns: {
          account_type: Database["public"]["Enums"]["app_role"]
          city: string
          created_at: string
          email: string
          full_name: string
          id: string
          is_admin: boolean
          phone: string
          same_cpf: number
          same_name: number
          same_phone: number
          sign_in: string
          state: string
          status: Database["public"]["Enums"]["profile_status"]
        }[]
      }
      admin_live_alerts: {
        Args: Record<PropertyKey, never>
        Returns: {
          at: string
          detail: string
          job_id: string
          job_title: string
          kind: string
          person: string
        }[]
      }
      admin_live_events: {
        Args: Record<PropertyKey, never>
        Returns: {
          checked_in: number
          checked_out: number
          city: string
          company_name: string
          ends_at: string
          gate_entries: number
          hired: number
          job_id: string
          late: number
          open_incidents: number
          starts_at: string
          title: string
        }[]
      }
      admin_mark_billing_paid: {
        Args: { _note?: string; _payment: string }
        Returns: undefined
      }
      admin_mark_deposit_received: {
        Args: { _payment: string }
        Returns: undefined
      }
      admin_mark_payout_done: { Args: { _payment: string }; Returns: undefined }
      admin_market_by_city: {
        Args: { _from: string; _to: string }
        Returns: {
          applicants_per_job: number
          city: string
          filled_pct: number
          hours_to_fill: number
          jobs: number
          state: string
        }[]
      }
      admin_market_by_role: {
        Args: { _from: string; _to: string }
        Returns: {
          applicants_per_job: number
          category_id: string
          filled_pct: number
          jobs: number
          mid_pay: number
          name: string
          no_show_pct: number
          positions: number
        }[]
      }
      admin_market_by_state: {
        Args: { _from: string; _to: string }
        Returns: {
          jobs: number
          state: string
        }[]
      }
      admin_market_campaigns: {
        Args: { _from: string; _to: string }
        Returns: {
          applicants_per_job: number
          city: string
          growth_pct: number
          jobs: number
          kind: string
          professionals: number
          state: string
        }[]
      }
      admin_market_kpis: { Args: { _from: string; _to: string }; Returns: Json }
      admin_market_monthly: {
        Args: { _months?: number }
        Returns: {
          filled: number
          month: string
          published: number
        }[]
      }
      admin_market_top_cities: {
        Args: { _from: string; _limit?: number; _to: string }
        Returns: {
          city: string
          jobs: number
          state: string
        }[]
      }
      admin_nav_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_new_registrations: {
        Args: { _days?: number }
        Returns: {
          account_type: Database["public"]["Enums"]["app_role"]
          city: string
          created_at: string
          id: string
          kind: string
          name: string
          state: string
        }[]
      }
      admin_notification_stats: { Args: { _days?: number }; Returns: Json }
      admin_nudge_company_payment: { Args: { _job: string }; Returns: number }
      admin_open_pro_fees: {
        Args: Record<PropertyKey, never>
        Returns: {
          blocked: boolean
          city: string
          name: string
          oldest_paid_at: string
          open_amount: number
          open_count: number
          professional_id: string
        }[]
      }
      admin_pay_seller: {
        Args: { _note?: string; _seller: string }
        Returns: number
      }
      admin_pay_withdrawal: {
        Args: { _id: string; _note?: string }
        Returns: number
      }
      admin_payment_disputes: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          company: string
          job: string
          last_at: string
          messages: number
          opened_at: string
          payment_id: string
          status: string
          worker: string
        }[]
      }
      admin_payment_followup: {
        Args: { _filter?: string }
        Returns: {
          company_id: string
          company_name: string
          company_reminded_at: string
          days_after: number
          ends_at: string
          job_id: string
          last_nudge_at: string
          last_paid_at: string
          methods: Json
          not_received: number
          nudges: number
          owner_name: string
          owner_phone: string
          paid: number
          starts_at: string
          title: string
          to_pay: number
          to_pay_amount: number
          worked: number
        }[]
      }
      admin_pending_professionals: {
        Args: Record<PropertyKey, never>
        Returns: {
          avatar_url: string
          bio: string
          birth_date: string
          city: string
          cpf_end: string
          created_at: string
          email: string
          experience_years: number
          full_name: string
          functions: string[]
          phone: string
          professional_id: string
          referred_by_name: string
          state: string
          submitted_at: string
        }[]
      }
      admin_person_packages: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_plan_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_id: string
          plan_name: string
          requested_at: string
        }[]
      }
      admin_plans: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          archived_at: string
          companies: number
          description: string
          events_per_month: number
          extra_event_price: number
          id: string
          kind: string
          min_months: number
          name: string
          price: number
          public: boolean
          unit: string
          used: boolean
        }[]
      }
      admin_pro_open_fee_rows: {
        Args: { _pro: string }
        Returns: {
          company: string
          fee: number
          gross: number
          job_id: string
          paid_at: string
          paid_method: string
          payment_id: string
          starts_at: string
          title: string
        }[]
      }
      admin_pro_ranking: {
        Args: { _city?: string; _days?: number }
        Returns: {
          avatar_url: string
          city: string
          compliments: number
          events: number
          full_name: string
          incidents: number
          last_event: string
          last_reward: string
          member_since: string
          no_shows: number
          professional_id: string
          rating: number
          ratings: number
          referrals: number
          referrals_worked: number
          rewards: number
          state: string
          teams: number
        }[]
      }
      admin_pro_rewards: {
        Args: { _pro: string }
        Returns: {
          amount: number
          created_at: string
          given_by: string
          id: string
          kind: string
          note: string
          title: string
        }[]
      }
      admin_reject_withdrawal: {
        Args: { _id: string; _reason: string }
        Returns: undefined
      }
      admin_remove_person_package: {
        Args: { _archive: boolean; _id: string }
        Returns: string
      }
      admin_remove_plan: {
        Args: { _archive: boolean; _id: string }
        Returns: string
      }
      admin_renew_seller_invite: { Args: { _token: string }; Returns: string }
      admin_resolve_payment_dispute: {
        Args: { _paid: boolean; _payment: string; _text: string }
        Returns: undefined
      }
      admin_revenue: { Args: { _from: string; _to: string }; Returns: Json }
      admin_revenue_report: {
        Args: { _from?: string; _to?: string }
        Returns: Json
      }
      admin_review_company: {
        Args: { _approve: boolean; _company: string; _reason?: string }
        Returns: undefined
      }
      admin_review_job: {
        Args: { _approve: boolean; _job: string; _reason?: string }
        Returns: Json
      }
      admin_review_professional: {
        Args: { _approve: boolean; _pro: string; _reason?: string }
        Returns: undefined
      }
      admin_save_person_package: {
        Args: {
          _active: boolean
          _founders_only?: boolean
          _id: string
          _name: string
          _people: number
          _price: number
        }
        Returns: string
      }
      admin_save_plan: { Args: { _data: Json; _id?: string }; Returns: string }
      admin_seller_invites: {
        Args: Record<PropertyKey, never>
        Returns: {
          company_pct: number
          created_at: string
          expired: boolean
          expires_at: string
          months: number
          name: string
          pro_fee_pct: number
          token: string
        }[]
      }
      admin_seller_withdrawals: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          decided_at: string
          document: string
          id: string
          invoice_number: string
          invoice_path: string
          phone: string
          pix_key: string
          reason: string
          requested_at: string
          seller: string
          seller_id: string
          status: string
        }[]
      }
      admin_sellers: {
        Args: Record<PropertyKey, never>
        Returns: {
          active: boolean
          companies: number
          company_pct: number
          document: string
          earned_total: number
          email: string
          full_name: string
          last_payout: string
          months: number
          phone: string
          pix_key: string
          pro_fee_pct: number
          profile_done: boolean
          requested: number
          seller_id: string
          unpaid: number
          workers: number
          workers_worked: number
        }[]
      }
      admin_send_campaign: {
        Args: {
          _body: string
          _category: string
          _city: string
          _job_ids?: string[]
          _only_worked: boolean
          _radius_km: number
          _state: string
          _title: string
        }
        Returns: Json
      }
      admin_set_auto_approval: { Args: { _on: boolean }; Returns: undefined }
      admin_set_company_face: {
        Args: { _company: string; _on: boolean }
        Returns: boolean
      }
      admin_set_company_plan: {
        Args: {
          _charge_now?: boolean
          _company: string
          _custom_events?: number
          _custom_extra?: number
          _custom_price?: number
          _due_day?: number
          _min_months?: number
          _plan: string
        }
        Returns: undefined
      }
      admin_set_company_ratings: {
        Args: { _company: string; _on: boolean }
        Returns: undefined
      }
      admin_set_company_trusted: {
        Args: { _company: string; _trusted: boolean }
        Returns: undefined
      }
      admin_set_exit_fee: {
        Args: { _booking: string; _charge: boolean }
        Returns: undefined
      }
      admin_set_fee_waiver: {
        Args: {
          _company: string
          _note?: string
          _on: boolean
          _until?: string
        }
        Returns: number
      }
      admin_set_founder: {
        Args: { _company: string; _note: string; _until: string }
        Returns: undefined
      }
      admin_set_profile_status: {
        Args: {
          _status: Database["public"]["Enums"]["profile_status"]
          _user: string
        }
        Returns: undefined
      }
      admin_set_seller_terms: {
        Args: {
          _active: boolean
          _company_pct: number
          _months: number
          _pro_fee_pct: number
          _seller: string
        }
        Returns: undefined
      }
      admin_set_team_access: {
        Args: { _access: string; _user: string }
        Returns: string
      }
      admin_settle_pro_fees: {
        Args: { _note?: string; _professional: string }
        Returns: number
      }
      admin_stats: {
        Args: { _city?: string; _from?: string; _state?: string; _to?: string }
        Returns: Json
      }
      admin_support_requests: {
        Args: { _status?: string }
        Returns: {
          account_type: string
          company: string
          created_at: string
          id: string
          last_body: string
          last_from_girajob: boolean
          messages: number
          phone: string
          status: string
          topic: string
          updated_at: string
          user_id: string
          who: string
        }[]
      }
      admin_switch_to_professional: {
        Args: { _user: string }
        Returns: undefined
      }
      announce_job: { Args: { _job: string }; Returns: Json }
      announce_job_internal: { Args: { _job: string }; Returns: number }
      answer_my_message: {
        Args: { _id: string; _note?: string; _response: string }
        Returns: undefined
      }
      answer_payment_dispute: {
        Args: {
          _file?: string
          _payment: string
          _received: boolean
          _text?: string
        }
        Returns: undefined
      }
      answer_register_closing: {
        Args: { _accept: boolean; _closing: string; _note?: string }
        Returns: string
      }
      answer_substitute_call: {
        Args: { _accept: boolean; _call: string }
        Returns: Json
      }
      answer_training_question: {
        Args: { _answer: string; _question: string }
        Returns: undefined
      }
      applicant_profile_status: {
        Args: { _job: string }
        Returns: {
          professional_id: string
          status: string
        }[]
      }
      application_day_conflict: {
        Args: { _exclude?: string; _job: string; _pro: string }
        Returns: Json
      }
      apply_commissions: {
        Args: { _booking?: string; _job: string }
        Returns: number
      }
      apply_to_job: {
        Args: { _job: string; _message?: string }
        Returns: string
      }
      apply_to_job_role: {
        Args: { _job: string; _message?: string; _role?: string }
        Returns: string
      }
      apply_with_travel: {
        Args: {
          _city?: string
          _here_lat?: number
          _here_lng?: number
          _job: string
          _message?: string
          _role?: string
        }
        Returns: string
      }
      archive_training_material: { Args: { _id: string }; Returns: undefined }
      attendance_list: {
        Args: { _full_cpf?: boolean; _job: string; _job_role?: string }
        Returns: {
          booking_id: string
          cpf: string
          entry_at: string
          entry_distance_m: number
          entry_document: string
          entry_method: string
          exit_at: string
          job_role_id: string
          name: string
          role_label: string
        }[]
      }
      attendance_list__all: {
        Args: { _full_cpf?: boolean; _job: string; _job_role?: string }
        Returns: {
          booking_id: string
          cpf: string
          entry_at: string
          entry_distance_m: number
          entry_document: string
          entry_method: string
          exit_at: string
          job_role_id: string
          name: string
          role_label: string
        }[]
      }
      auto_approval_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      billing_charge_event_extra: { Args: { _job: string }; Returns: string }
      billing_charge_extra_hires: {
        Args: { _company: string }
        Returns: string
      }
      billing_ensure_monthly: { Args: { _company: string }; Returns: string }
      billing_mark_paid_internal: {
        Args: { _by: string; _note: string; _payment: string }
        Returns: undefined
      }
      billing_ref: { Args: { _id: string }; Returns: string }
      billing_terms: {
        Args: { _company: string }
        Returns: {
          avulsa_price: number
          billing_blocked: boolean
          credits: number
          due_day: number
          events: number
          extra_price: number
          has_plan: boolean
          kind: string
          locked_until: string
          period_end: string
          period_start: string
          plan_id: string
          plan_name: string
          price: number
          unit: string
          used: number
        }[]
      }
      billing_usage_alert: { Args: { _company: string }; Returns: undefined }
      block_professional: {
        Args: { _company: string; _pro: string; _reason?: string }
        Returns: Json
      }
      blocked_by_company: { Args: { _company: string }; Returns: boolean }
      booking_commission_pct: { Args: { _booking: string }; Returns: number }
      booking_sales_total: { Args: { _booking: string }; Returns: number }
      booking_sells: { Args: { _booking: string }; Returns: boolean }
      booking_training: {
        Args: { _booking: string }
        Returns: {
          archived: boolean
          categories: string[]
          company_id: string
          created_at: string
          created_by: string
          description: string | null
          file_path: string | null
          id: string
          job_id: string | null
          kind: string
          title: string
          updated_at: string
          url: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "training_materials"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      buy_person_package: {
        Args: { _company: string; _package: string }
        Returns: string
      }
      buy_single_events: {
        Args: { _company: string; _qty?: number }
        Returns: string
      }
      call_from_waitlist: { Args: { _job_role: string }; Returns: number }
      call_substitutes: {
        Args: {
          _announce?: boolean
          _arrive_by?: string
          _job: string
          _note?: string
          _pros: string[]
          _role: string
          _share_link?: boolean
          _spots?: number
        }
        Returns: Json
      }
      call_waitlist_internal: {
        Args: { _job: string; _now: string; _role: string }
        Returns: number
      }
      campaign_audience: {
        Args: {
          _category: string
          _city: string
          _only_worked: boolean
          _radius_km: number
          _state: string
        }
        Returns: {
          professional_id: string
        }[]
      }
      can_read_linked_media: {
        Args: { _bucket: string; _path: string }
        Returns: boolean
      }
      can_read_training_file: { Args: { _name: string }; Returns: boolean }
      can_see_partner_panel: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cancel_job: { Args: { _job: string; _reason: string }; Returns: Json }
      cancel_seller_withdrawal: { Args: { _id: string }; Returns: undefined }
      cancel_single_events: { Args: { _payment: string }; Returns: undefined }
      category_key: { Args: { _text: string }; Returns: string }
      category_slug: { Args: { _text: string }; Returns: string }
      charge_event_extras: { Args: { _job: string }; Returns: string }
      check_in_booking: {
        Args: { _token: string }
        Returns: {
          booking_id: string
          checked_in_at: string
          ends_at: string
          job_title: string
          professional_name: string
          starts_at: string
        }[]
      }
      check_in_by_location: {
        Args: { _booking: string; _lat: number; _lng: number }
        Returns: Json
      }
      check_out_by_location: {
        Args: { _booking: string; _lat: number; _lng: number }
        Returns: Json
      }
      check_payment_file: { Args: { _file: string }; Returns: string }
      check_support_file: {
        Args: { _file: string; _request: string }
        Returns: undefined
      }
      choose_account_type: {
        Args: { _type: Database["public"]["Enums"]["app_role"] }
        Returns: undefined
      }
      choose_plan: {
        Args: { _company: string; _plan: string }
        Returns: undefined
      }
      city_position: {
        Args: { _city: string; _state: string }
        Returns: Record<string, unknown>
      }
      close_register: {
        Args: {
          _amounts: Json
          _booking: string
          _cash_counted?: number
          _note?: string
        }
        Returns: Json
      }
      close_substitute_call: { Args: { _call: string }; Returns: undefined }
      close_support: { Args: { _request: string }; Returns: undefined }
      company_area_options: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          category_id: string
          job_id: string
          open: boolean
          starts_at: string
          title: string
        }[]
      }
      company_attention: {
        Args: { _company: string }
        Returns: {
          amount: number
          job_id: string
          jobs: number
          key: string
          total: number
        }[]
      }
      company_balance: { Args: { _company: string }; Returns: number }
      company_blocked_list: {
        Args: { _company: string }
        Returns: {
          created_at: string
          full_name: string
          professional_id: string
          reason: string
        }[]
      }
      company_can: {
        Args: { _company: string; _perm: string }
        Returns: boolean
      }
      company_can_publish: { Args: { _company: string }; Returns: boolean }
      company_display_info: {
        Args: {
          _job: Omit<
            Database["public"]["Tables"]["jobs"]["Row"],
            Database["public"]["Tables"]["jobs"]["ComputedFields"]
          >
        }
        Returns: {
          id: string | null
          logo_url: string | null
          name: string | null
        }
        SetofOptions: {
          from: "jobs"
          to: "company_display_info"
          isOneToOne: true
          isSetofReturn: true
        }
      }
      company_face_on: { Args: { _company: string }; Returns: boolean }
      company_finance: {
        Args: { _company: string; _month: string }
        Returns: Json
      }
      company_first_payment: { Args: { _company: string }; Returns: Json }
      company_first_steps: { Args: { _company: string }; Returns: Json }
      company_has_in_team: {
        Args: { _company: string; _pro: string }
        Returns: boolean
      }
      company_knows_professional: {
        Args: { _company: string; _pro: string }
        Returns: boolean
      }
      company_member_any: { Args: { _company: string }; Returns: boolean }
      company_member_scopes: {
        Args: Record<PropertyKey, never>
        Returns: {
          categories: string[]
          job_titles: string[]
          jobs: string[]
          member_id: string
          until: string
        }[]
      }
      company_members_list: {
        Args: Record<PropertyKey, never>
        Returns: {
          accepted_at: string
          contact: string
          created_at: string
          entries: number
          id: string
          invite_expires_at: string
          last_entry_at: string
          name: string
          perms: string[]
          status: string
        }[]
      }
      company_packages_status: { Args: { _company: string }; Returns: Json }
      company_paid_by_job: {
        Args: { _company: string }
        Returns: {
          job_id: string
          paid_amount: number
          paid_people: number
          status: string
        }[]
      }
      company_payment_overview: {
        Args: { _company: string }
        Returns: {
          deposit_open: boolean
          ends_at: string
          entered: number
          hired: number
          job_id: string
          open_disputes: number
          paid: number
          payer: string
          starts_at: string
          title: string
          to_pay: number
          to_pay_amount: number
        }[]
      }
      company_plan_status: { Args: { _company: string }; Returns: Json }
      company_sees_ratings: { Args: { _company: string }; Returns: boolean }
      company_training_materials: {
        Args: { _company: string }
        Returns: {
          acknowledged: number
          categories: string[]
          category_names: string[]
          created_at: string
          description: string
          file_path: string
          id: string
          kind: string
          people: number
          title: string
          url: string
        }[]
      }
      company_uses_packages: { Args: { _company: string }; Returns: boolean }
      confirm_exit: {
        Args: { _booking: string; _reason?: string }
        Returns: undefined
      }
      confirm_hire: { Args: { _app: string }; Returns: string }
      confirm_kit: { Args: { _booking: string }; Returns: number }
      confirm_presence: { Args: { _booking: string }; Returns: undefined }
      confirm_sales_import: { Args: { _import: string }; Returns: undefined }
      contractor_events_report: {
        Args: Record<PropertyKey, never>
        Returns: {
          balance: number
          checkins: number
          fees: number
          hired: number
          job_id: string
          labor_cost: number
          positions: number
          pro_payout: number
          revenue: number
          starts_at: string
          status: Database["public"]["Enums"]["job_status"]
          title: string
        }[]
      }
      contractor_fee_pct: { Args: Record<PropertyKey, never>; Returns: number }
      cpf_is_valid: { Args: { _cpf: string }; Returns: boolean }
      create_company_member: {
        Args: { _contact: string; _name: string; _perms: string[] }
        Returns: Json
      }
      create_job_series: {
        Args: {
          _auto_publish?: boolean
          _invite_team?: string
          _job: string
          _until?: string
          _weekdays: number[]
          _weeks?: number
        }
        Returns: string
      }
      create_sales_import: {
        Args: {
          _file_name: string
          _format: string
          _hours?: Json
          _job: string
          _lines: Json
        }
        Returns: string
      }
      decide_category_request: {
        Args: {
          _approve: boolean
          _name?: string
          _reason?: string
          _request: string
        }
        Returns: string
      }
      decline_direct_hire: { Args: { _call: string }; Returns: undefined }
      decline_presence: { Args: { _booking: string }; Returns: undefined }
      decline_waitlist_call: { Args: { _waitlist: string }; Returns: undefined }
      delete_event_revenue: { Args: { _id: string }; Returns: undefined }
      delete_my_account: {
        Args: { _reason?: string; _reason_code?: string }
        Returns: string
      }
      delete_my_face: { Args: Record<PropertyKey, never>; Returns: undefined }
      deliver_kit: { Args: { _booking: string; _items: Json }; Returns: number }
      deposit_mark_received_internal: {
        Args: { _by: string; _payment: string }
        Returns: undefined
      }
      dismiss_booking: {
        Args: { _booking: string; _reason: string }
        Returns: undefined
      }
      dismiss_first_steps: { Args: { _company: string }; Returns: undefined }
      distance_m: {
        Args: { _lat1: number; _lat2: number; _lng1: number; _lng2: number }
        Returns: number
      }
      end_work_early: {
        Args: { _booking: string; _note?: string; _outcome: string }
        Returns: Json
      }
      events_plans_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      exit_ready: { Args: { _booking: string }; Returns: boolean }
      expand_job_role: {
        Args: { _ask_referral?: boolean; _extra: number; _job_role: string }
        Returns: Json
      }
      extra_hires_billed: {
        Args: { _company: string; _period: string }
        Returns: number
      }
      face_descriptor_ok: { Args: { _d: number[] }; Returns: boolean }
      face_distance: { Args: { a: number[]; b: number[] }; Returns: number }
      face_entry_available: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      fee_waived: {
        Args: { _company: string; _event_at: string }
        Returns: boolean
      }
      first_payment_due_internal: { Args: { _company: string }; Returns: Json }
      generate_payment_list: { Args: { _job: string }; Returns: number }
      get_booking_qr: { Args: { _booking: string }; Returns: string }
      girajob_invite_info: { Args: { _token: string }; Returns: Json }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hire_all_candidates: {
        Args: { _job: string; _role?: string }
        Returns: Json
      }
      hire_from_reserve_now: {
        Args: {
          _arrive_by?: string
          _job: string
          _note?: string
          _pros: string[]
          _role: string
        }
        Returns: Json
      }
      hires_used: {
        Args: { _company: string; _from: string; _to: string }
        Returns: number
      }
      hires_used_done: {
        Args: { _company: string; _from: string; _to: string }
        Returns: number
      }
      invite_info: { Args: { _token: string }; Returns: Json }
      invite_internal: {
        Args: { _pro: string; _role: string }
        Returns: boolean
      }
      invite_professionals: {
        Args: { _job_role: string; _professionals: string[] }
        Returns: Json
      }
      invite_team: { Args: { _job: string; _team: string }; Returns: Json }
      invite_team_internal: {
        Args: { _job: string; _team: string }
        Returns: Json
      }
      is_adult: { Args: { _birth: string }; Returns: boolean }
      is_founder: { Args: { _company: string }; Returns: boolean }
      is_girajob_partner: { Args: { _user: string }; Returns: boolean }
      is_valid_cpf: { Args: { _v: string }; Returns: boolean }
      job_applicant_track_record: {
        Args: { _job: string }
        Returns: {
          completed_jobs: number
          professional_id: string
          recent_no_show: boolean
        }[]
      }
      job_applicant_track_record__all: {
        Args: { _job: string }
        Returns: {
          completed_jobs: number
          professional_id: string
          recent_no_show: boolean
        }[]
      }
      job_applicants: {
        Args: { _job: string }
        Returns: {
          application_id: string
          avatar_url: string
          avg_rating: number
          categories: string[]
          city: string
          conflict_note: string
          created_at: string
          distance_km: number
          full_name: string
          has_conflict: boolean
          message: string
          professional_id: string
          state: string
          status: Database["public"]["Enums"]["application_status"]
        }[]
      }
      job_applicants__all: {
        Args: { _job: string }
        Returns: {
          application_id: string
          avatar_url: string
          avg_rating: number
          categories: string[]
          city: string
          conflict_note: string
          created_at: string
          distance_km: number
          full_name: string
          has_conflict: boolean
          message: string
          professional_id: string
          state: string
          status: Database["public"]["Enums"]["application_status"]
        }[]
      }
      job_applicants_with_role: { Args: { _job: string }; Returns: Json[] }
      job_cancel_info: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          cancel_reason: string
          cancelled_at: string
          late_cancellation: boolean
        }[]
      }
      job_checkin_board: {
        Args: { _job: string; _now?: string }
        Returns: {
          arrived_at: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          in_distance_m: number
          in_document: string
          in_method: string
          job_role_id: string
          out_method: string
          professional_name: string
          role_label: string
          starts_at: string
          status: string
        }[]
      }
      job_checkin_board__all: {
        Args: { _job: string; _now?: string }
        Returns: {
          arrived_at: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          in_distance_m: number
          in_document: string
          in_method: string
          job_role_id: string
          out_method: string
          professional_name: string
          role_label: string
          starts_at: string
          status: string
        }[]
      }
      job_commissions: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          commission: number
          commission_pct: number
          entered: boolean
          from_role: boolean
          manual: boolean
          name: string
          role_label: string
          sales: number
          typed: number
        }[]
      }
      job_confirmations: {
        Args: { _job: string }
        Returns: {
          awaiting: number
          confirmed: number
          declined: number
          job_role_id: string
          not_asked: number
          role_label: string
        }[]
      }
      job_confirmations__all: {
        Args: { _job: string }
        Returns: {
          awaiting: number
          confirmed: number
          declined: number
          job_role_id: string
          not_asked: number
          role_label: string
        }[]
      }
      job_days_board: {
        Args: { _job: string }
        Returns: {
          arrived_at: string
          auto_checkout: boolean
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          day_no: number
          ends_at: string
          exit_outcome: string
          late_minutes: number
          name: string
          pay_amount: number
          role_label: string
          starts_at: string
          state: string
        }[]
      }
      job_exit_outcomes: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          exit_note: string
          exit_outcome: string
          exit_set_at: string
        }[]
      }
      job_face_enabled: { Args: { _job: string }; Returns: boolean }
      job_fee_waived: { Args: { _job: string }; Returns: boolean }
      job_hired_contacts: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          phone: string
        }[]
      }
      job_is_multiday: { Args: { _job: string }; Returns: boolean }
      job_kit: {
        Args: { _job: string }
        Returns: {
          id: string
          item_order: number
          job_role_id: string
          kind: string
          label: string
          role_label: string
        }[]
      }
      job_kit_board: {
        Args: { _job: string }
        Returns: {
          amount: number
          booking_id: string
          delivered_at: string
          item_id: string
          kind: string
          label: string
          note: string
          received_at: string
          return_note: string
          returned_amount: number
          returned_at: string
        }[]
      }
      job_leave_requests: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          note: string
          requested_at: string
        }[]
      }
      job_messages_board: {
        Args: { _job: string }
        Returns: {
          arrived_at: string
          avatar_url: string
          body: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          created_at: string
          full_name: string
          id: string
          kind: string
          place: string
          priority: string
          professional_id: string
          read_at: string
          reminded_at: string
          responded_at: string
          response: string
          response_note: string
          role_label: string
          sender_name: string
          silent_minutes: number
          team_message_id: string
        }[]
      }
      job_payment_board: { Args: { _job: string }; Returns: Json }
      job_payment_list: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          booking_status: Database["public"]["Enums"]["booking_status"]
          checked_in_at: string
          contractor_fee: number
          fee: number
          gross: number
          net: number
          payment_id: string
          payment_status: string
          pix_key: string
          pix_key_type: string
          pro_fee: number
          professional_name: string
          total_charge: number
        }[]
      }
      job_payment_list_with_role: { Args: { _job: string }; Returns: Json[] }
      job_person_history: {
        Args: { _job: string; _pro: string }
        Returns: {
          events: number
          first_event: string
          late: number
          late_cancels: number
          no_shows: number
          rating: number
          reviews: number
        }[]
      }
      job_pipeline: {
        Args: { _job: string }
        Returns: {
          application_id: string
          applied_at: string
          avatar_url: string
          booking_id: string
          cancel_reason: string
          checked_in_at: string
          checked_out_at: string
          confirm_deadline: string
          confirmed_at: string
          full_name: string
          paid_at: string
          professional_id: string
          reminded_at: string
          role_label: string
          stage: string
          starts_at: string
        }[]
      }
      job_pipeline__all: {
        Args: { _job: string }
        Returns: {
          application_id: string
          applied_at: string
          avatar_url: string
          booking_id: string
          cancel_reason: string
          checked_in_at: string
          checked_out_at: string
          confirm_deadline: string
          confirmed_at: string
          full_name: string
          paid_at: string
          professional_id: string
          reminded_at: string
          role_label: string
          stage: string
          starts_at: string
        }[]
      }
      job_register: { Args: { _job: string }; Returns: Json }
      job_review_board: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          checked_in: boolean
          ends_at: string
          full_name: string
          in_team: boolean
          my_rating: number
          opens_at: string
          professional_id: string
          role_label: string
        }[]
      }
      job_review_board__all: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          checked_in: boolean
          ends_at: string
          full_name: string
          in_team: boolean
          my_rating: number
          opens_at: string
          professional_id: string
          role_label: string
        }[]
      }
      job_role_availability: {
        Args: { _job: string }
        Returns: {
          filled: number
          job_role_id: string
        }[]
      }
      job_substitute_calls: {
        Args: { _job: string }
        Returns: {
          accepted: Json
          arrive_by: string
          call_id: string
          created_at: string
          declined: number
          filled: number
          invited: number
          open: boolean
          role_label: string
          spots: number
        }[]
      }
      job_team_messages_list: {
        Args: { _job: string }
        Returns: {
          answered: number
          body: string
          cant: number
          created_at: string
          going: number
          id: string
          people: string
          place: string
          priority: string
          read: number
          recipients: number
          roles: string
          seen: number
          sender: string
          target: string
        }[]
      }
      job_time_conflicts: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          full_name: string
          note: string
          professional_id: string
        }[]
      }
      job_time_conflicts_internal: {
        Args: { _job: string }
        Returns: {
          booking_id: string
          full_name: string
          note: string
          professional_id: string
        }[]
      }
      job_time_history: {
        Args: { _job: string }
        Returns: {
          created_at: string
          new_ends: string
          new_starts: string
          old_ends: string
          old_starts: string
          role_label: string
        }[]
      }
      job_training_materials: {
        Args: { _job: string }
        Returns: {
          categories: string[]
          category_names: string[]
          description: string
          file_path: string
          for_job: boolean
          id: string
          kind: string
          title: string
          url: string
        }[]
      }
      job_training_questions: {
        Args: { _job: string }
        Returns: {
          answer: string
          answered_at: string
          asked_at: string
          booking_id: string
          full_name: string
          id: string
          material: string
          question: string
        }[]
      }
      job_training_status: {
        Args: { _job: string }
        Returns: {
          acknowledged: number
          booking_id: string
          first_time: boolean
          full_name: string
          open_questions: number
          opened: number
          professional_id: string
          role_label: string
          total: number
        }[]
      }
      job_travel_info: {
        Args: { _job: string }
        Returns: {
          application_id: string
          distance_km: number
          here_at: string
          here_km: number
          home_city: string
          home_state: string
          travel_city: string
        }[]
      }
      jobs_in_area: {
        Args: {
          _max_lat: number
          _max_lng: number
          _min_lat: number
          _min_lng: number
        }
        Returns: {
          approx_lat: number
          approx_lng: number
          category_id: string
          category_name: string
          city: string
          company_name: string
          ends_at: string
          id: string
          pay_amount: number
          roles: Json
          starts_at: string
          state: string
          title: string
          venue_name: string
        }[]
      }
      join_substitute_link: { Args: { _token: string }; Returns: string }
      kit_gate_ok: { Args: { _booking: string }; Returns: boolean }
      link_sales_line: {
        Args: {
          _booking?: string
          _ignore?: boolean
          _line: string
          _remember?: boolean
        }
        Returns: undefined
      }
      manual_check_in: {
        Args: { _booking: string; _document_type: string; _reason: string }
        Returns: string
      }
      manual_check_out: {
        Args: { _booking: string; _reason: string }
        Returns: string
      }
      mark_campaign_shared: { Args: { _campaign: string }; Returns: undefined }
      mark_payments_paid: {
        Args: {
          _method: string
          _note?: string
          _paid_at?: string
          _payments: string[]
        }
        Returns: number
      }
      market_jobs: {
        Args: { _from: string; _to: string }
        Returns: {
          applicants: number
          city: string
          filled: boolean
          hired: number
          hours_to_fill: number
          job_id: string
          positions: number
          published: string
          state: string
        }[]
      }
      market_pay: {
        Args: { _city: string; _state: string }
        Returns: {
          category_id: string
          high: number
          low: number
          mid: number
          sample: number
          scope: string
        }[]
      }
      mask_email: { Args: { _email: string }; Returns: string }
      member_scope: { Args: { _company: string }; Returns: string[] }
      member_scope_categories: { Args: { _company: string }; Returns: string[] }
      member_scope_jobs: { Args: { _company: string }; Returns: string[] }
      message_sender_name: { Args: { _company: string }; Returns: string }
      mp_charge_created: {
        Args: {
          _expires: string
          _id: string
          _mp_status: string
          _order: string
          _qr: string
          _qr64: string
          _ticket: string
        }
        Returns: undefined
      }
      mp_charge_failed: {
        Args: { _error: string; _id: string }
        Returns: undefined
      }
      mp_my_charge: { Args: { _id: string }; Returns: Json }
      mp_order_of: { Args: { _id: string }; Returns: string }
      mp_order_update: {
        Args: {
          _closed: boolean
          _mp_status: string
          _order: string
          _paid: boolean
          _paid_amount: number
        }
        Returns: string
      }
      mp_reuse_or_create: {
        Args: {
          _amount: number
          _company: string
          _description: string
          _ids: string[]
          _purpose: string
        }
        Returns: Json
      }
      mp_start_company_charge: { Args: { _payment: string }; Returns: Json }
      mp_start_pro_fee_charge: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      multiday_finalize: {
        Args: { _booking: string; _now: string }
        Returns: undefined
      }
      multiday_store_day: { Args: { _booking: string }; Returns: undefined }
      my_account_deletion_check: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      my_booking_payments: {
        Args: Record<PropertyKey, never>
        Returns: {
          booking_id: string
          dispute_status: string
          not_received_at: string
          paid_at: string
          paid_method: string
          payer: string
          payment_id: string
          status: string
        }[]
      }
      my_campaign: { Args: { _campaign: string }; Returns: Json }
      my_company_sees_ratings: { Args: { _company: string }; Returns: boolean }
      my_company_size: { Args: { _company: string }; Returns: Json }
      my_earnings: {
        Args: { _month: string }
        Returns: {
          bonus: number
          booking_id: string
          company_name: string
          ends_at: string
          entry_at: string
          exit_at: string
          gross: number
          job_id: string
          job_title: string
          net: number
          not_received_at: string
          paid_at: string
          paid_method: string
          payer: string
          payment_id: string
          pro_fee: number
          role_label: string
          starts_at: string
          status: string
        }[]
      }
      my_face_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          consent_at: string
          registered: boolean
          updated_at: string
        }[]
      }
      my_girajob_access: { Args: Record<PropertyKey, never>; Returns: string }
      my_incidents: {
        Args: Record<PropertyKey, never>
        Returns: {
          against: string
          can_reply: boolean
          created_at: string
          decision: string
          decision_note: string
          id: string
          job_id: string
          job_title: string
          kind: string
          mine: boolean
          other_name: string
          reply: string
          reply_deadline: string
          report: string
          starts_at: string
          status: string
          suspend_days: number
        }[]
      }
      my_invites: {
        Args: Record<PropertyKey, never>
        Returns: {
          city: string
          company_name: string
          ends_at: string
          invite_id: string
          job_id: string
          job_role_id: string
          job_title: string
          pay_amount: number
          role_label: string
          starts_at: string
        }[]
      }
      my_kit: {
        Args: { _booking: string }
        Returns: {
          amount: number
          delivered_at: string
          item_id: string
          kind: string
          label: string
          note: string
          received_at: string
          returned_amount: number
          returned_at: string
        }[]
      }
      my_kit_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          booking_id: string
          items: number
        }[]
      }
      my_member_scope: {
        Args: Record<PropertyKey, never>
        Returns: {
          categories: string[]
          company_id: string
          job_titles: string[]
          jobs: string[]
          names: string[]
        }[]
      }
      my_memberships: {
        Args: Record<PropertyKey, never>
        Returns: {
          company: string
          company_id: string
          logo_url: string
          member_id: string
          perms: string[]
        }[]
      }
      my_messages: {
        Args: Record<PropertyKey, never>
        Returns: {
          body: string
          company_logo: string
          company_name: string
          created_at: string
          id: string
          job_id: string
          job_starts_at: string
          job_title: string
          kind: string
          place: string
          priority: string
          read_at: string
          responded_at: string
          response: string
          response_note: string
          sender_name: string
        }[]
      }
      my_open_fees: { Args: Record<PropertyKey, never>; Returns: Json }
      my_plan_request: { Args: { _company: string }; Returns: Json }
      my_referral_code: { Args: Record<PropertyKey, never>; Returns: string }
      my_referrals: {
        Args: Record<PropertyKey, never>
        Returns: {
          approved: boolean
          first_name: string
          joined_at: string
          worked: boolean
        }[]
      }
      my_register_closings: {
        Args: { _booking: string }
        Returns: {
          amounts: Json
          answer_note: string
          cash_counted: number
          cash_sales: number
          change_given: number
          closed_at: string
          day_no: number
          difference: number
          id: string
          note: string
          status: string
          total: number
        }[]
      }
      my_register_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          booking_id: string
          closings: number
        }[]
      }
      my_rewards: {
        Args: Record<PropertyKey, never>
        Returns: {
          amount: number
          created_at: string
          kind: string
          title: string
        }[]
      }
      my_seller_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      my_substitute_call: {
        Args: { _call: string }
        Returns: {
          arrive_by: string
          booking_id: string
          call_id: string
          city: string
          company_name: string
          ends_at: string
          job_id: string
          my_answer: string
          note: string
          open: boolean
          pay_amount: number
          role_label: string
          state: string
          title: string
          venue_name: string
        }[]
      }
      my_support_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          id: string
          last_body: string
          last_from_girajob: boolean
          status: string
          topic: string
          updated_at: string
        }[]
      }
      my_team: {
        Args: { _company: string; _date?: string }
        Returns: {
          avatar_url: string
          avg_rating: number
          free_on_date: boolean
          full_name: string
          is_favorite: boolean
          jobs_with_company: number
          last_worked_at: string
          lates: number
          no_shows: number
          note: string
          professional_id: string
          roles: string[]
          teams: Json
        }[]
      }
      my_training: {
        Args: { _booking: string }
        Returns: {
          acknowledged_at: string
          description: string
          file_path: string
          kind: string
          material_id: string
          opened_at: string
          questions: Json
          title: string
          url: string
        }[]
      }
      my_training_pending: {
        Args: Record<PropertyKey, never>
        Returns: {
          booking_id: string
          pending: number
          total: number
        }[]
      }
      new_invite_token: { Args: Record<PropertyKey, never>; Returns: string }
      notice_wants_email: { Args: { _title: string }; Returns: boolean }
      notify: {
        Args: {
          _body: string
          _data?: Json
          _kind?: string
          _link: string
          _title: string
          _urgent?: boolean
          _user: string
        }
        Returns: undefined
      }
      notify_admins: {
        Args: { _body: string; _kind: string; _link: string; _title: string }
        Returns: undefined
      }
      open_incident: {
        Args: { _booking: string; _kind: string; _report: string }
        Returns: string
      }
      open_my_message: { Args: { _id: string }; Returns: Json }
      open_support_request: {
        Args: { _company?: string; _message: string; _topic: string }
        Returns: string
      }
      overdue_extra_hires: {
        Args: { _company: string }
        Returns: {
          amount: number
          due_date: string
        }[]
      }
      own_application_on: {
        Args: { _job: string; _pro: string }
        Returns: string
      }
      owner_invite_info: { Args: { _token: string }; Returns: Json }
      owns_company: { Args: { _company: string }; Returns: boolean }
      package_open_to: {
        Args: {
          _company: string
          _package: Omit<
            Database["public"]["Tables"]["person_packages"]["Row"],
            Database["public"]["Tables"]["person_packages"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      packages_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      packages_on_paid: { Args: { _payment: string }; Returns: undefined }
      partner_overview: { Args: { _months?: number }; Returns: Json }
      pay_days: { Args: { _booking: string }; Returns: number }
      payment_followup_rows: {
        Args: { _now?: string }
        Returns: {
          company_id: string
          company_name: string
          days_after: number
          ends_at: string
          job_id: string
          last_paid_at: string
          methods: Json
          not_received: number
          owner_id: string
          paid: number
          starts_at: string
          title: string
          to_pay: number
          to_pay_amount: number
          worked: number
        }[]
      }
      payment_for_booking: { Args: { _booking: string }; Returns: string }
      payment_instructions: { Args: { _payment: string }; Returns: Json }
      payment_party: { Args: { _payment: string }; Returns: string }
      payment_reminder_text: {
        Args: { _days: number; _title: string; _to_pay: number }
        Returns: string
      }
      payment_thread: { Args: { _payment: string }; Returns: Json }
      person_extra_price: { Args: { _company: string }; Returns: number }
      plan_start_internal: {
        Args: { _by: string; _company: string; _plan: string }
        Returns: undefined
      }
      portaria_board: {
        Args: { _job: string }
        Returns: {
          arrived_at: string
          avatar_url: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          entry_method: string
          name: string
          phone: string
          role_label: string
          starts_at: string
          status: string
          validated_by_name: string
        }[]
      }
      portaria_board__all: {
        Args: { _job: string }
        Returns: {
          arrived_at: string
          avatar_url: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          entry_method: string
          name: string
          phone: string
          role_label: string
          starts_at: string
          status: string
          validated_by_name: string
        }[]
      }
      portaria_check_in: {
        Args: { _booking: string; _method: string; _proof: string }
        Returns: string
      }
      portaria_check_out: {
        Args: { _booking: string; _method: string }
        Returns: undefined
      }
      portaria_events: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_gate: boolean
          checked_in: number
          company: string
          ends_at: string
          hired: number
          job_id: string
          methods: string[]
          starts_at: string
          title: string
          venue: string
        }[]
      }
      portaria_events__all: {
        Args: Record<PropertyKey, never>
        Returns: {
          can_gate: boolean
          checked_in: number
          company: string
          ends_at: string
          hired: number
          job_id: string
          methods: string[]
          starts_at: string
          title: string
          venue: string
        }[]
      }
      portaria_face_coverage: {
        Args: { _job: string }
        Returns: {
          total: number
          with_face: number
        }[]
      }
      portaria_face_match: {
        Args: { _descriptor: number[]; _job: string }
        Returns: {
          avatar_url: string
          booking_id: string
          checked_in_at: string
          confirmed: boolean
          distance: number
          match_id: string
          method: string
          name: string
          role_label: string
          starts_at: string
          verified: boolean
        }[]
      }
      portaria_flag: {
        Args: { _booking: string; _note?: string }
        Returns: undefined
      }
      portaria_identify: {
        Args: { _code?: string; _job: string; _qr?: string }
        Returns: {
          avatar_url: string
          booking_id: string
          checked_in_at: string
          confirmed: boolean
          method: string
          name: string
          role_label: string
          starts_at: string
          verified: boolean
        }[]
      }
      portaria_identify__all: {
        Args: { _code?: string; _job: string; _qr?: string }
        Returns: {
          avatar_url: string
          booking_id: string
          checked_in_at: string
          confirmed: boolean
          method: string
          name: string
          role_label: string
          starts_at: string
          verified: boolean
        }[]
      }
      pro_fee_blocks_checkin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pro_fee_for: { Args: { _gross: number }; Returns: number }
      pro_fee_for_company: {
        Args: { _company: string; _event_at: string; _gross: number }
        Returns: number
      }
      pro_fee_grace_days: { Args: Record<PropertyKey, never>; Returns: number }
      pro_open_fee_rows: {
        Args: { _user: string }
        Returns: {
          amount: number
          job_id: string
          paid_at: string
          payment_id: string
          starts_at: string
          title: string
        }[]
      }
      pro_rating_for: {
        Args: { _company: string; _pro: string }
        Returns: number
      }
      pro_unpaid_fee_limit: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      process_billing: { Args: Record<PropertyKey, never>; Returns: Json }
      process_booking_closure: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_confirm_last_call: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_fee_warnings: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_job_closure: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_job_series: {
        Args: { _series?: string; _today?: string }
        Returns: Json
      }
      process_late_checkins: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_multiday: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_open_applications: {
        Args: { _job?: string; _now: string }
        Returns: number
      }
      process_payment_followup: { Args: { _now?: string }; Returns: number }
      process_person_packages: { Args: { _now?: string }; Returns: undefined }
      process_plan_event_extras: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      process_presence_and_waitlist: {
        Args: { _job?: string; _now?: string }
        Returns: Json
      }
      process_review_prompts: {
        Args: { _job?: string; _now?: string }
        Returns: number
      }
      process_signup_reminders: { Args: { _now?: string }; Returns: number }
      process_training_reminders: {
        Args: { _job?: string; _now: string }
        Returns: number
      }
      process_whatsapp_events: { Args: { _limit?: number }; Returns: number }
      public_job: { Args: { _job: string }; Returns: Json }
      public_packages: { Args: Record<PropertyKey, never>; Returns: Json }
      public_plans: {
        Args: Record<PropertyKey, never>
        Returns: {
          description: string
          extra_price: number
          id: string
          included: number
          min_months: number
          name: string
          price: number
        }[]
      }
      rating_badges: {
        Args: { _company: string; _pros: string[] }
        Returns: {
          badge: string
          professional_id: string
          rating: number
          reviews: number
        }[]
      }
      refresh_seller_commissions: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      register_is_cash: { Args: { _method: string }; Returns: boolean }
      register_ok: { Args: { _booking: string }; Returns: boolean }
      release_booking_internal: {
        Args: { _booking: string; _now: string; _reason: string }
        Returns: undefined
      }
      remind_presence: {
        Args: { _bookings?: string[]; _job: string }
        Returns: Json
      }
      remind_unread_messages: {
        Args: { _job: string; _message?: string; _team_message?: string }
        Returns: number
      }
      remove_company_member: { Args: { _member: string }; Returns: undefined }
      remove_favorite: {
        Args: { _company: string; _professional: string }
        Returns: undefined
      }
      remove_from_waitlist: { Args: { _waitlist: string }; Returns: undefined }
      renew_member_invite: { Args: { _member: string }; Returns: string }
      reply_incident: {
        Args: { _incident: string; _reply: string }
        Returns: undefined
      }
      reply_payment_dispute: {
        Args: { _file?: string; _payment: string; _text: string }
        Returns: undefined
      }
      reply_support: {
        Args: { _body?: string; _file?: string; _request: string }
        Returns: undefined
      }
      report_billing_paid: { Args: { _payment: string }; Returns: undefined }
      report_payment_not_received: {
        Args: { _file?: string; _note?: string; _payment: string }
        Returns: undefined
      }
      request_category: {
        Args: { _job?: string; _name: string }
        Returns: Json
      }
      request_early_leave: {
        Args: { _booking: string; _note: string }
        Returns: string
      }
      request_payout: { Args: { _job: string }; Returns: string }
      request_seller_withdrawal: {
        Args: { _invoice_number?: string; _invoice_path?: string }
        Returns: number
      }
      resolve_incident: {
        Args: {
          _days?: number
          _decision: string
          _incident: string
          _note?: string
        }
        Returns: undefined
      }
      resync_job_times: {
        Args: { _job: string; _role?: string }
        Returns: number
      }
      return_kit: { Args: { _booking: string; _items: Json }; Returns: Json }
      revenue_rows_internal: {
        Args: { _from: string; _to: string }
        Returns: {
          amount: number
          at: string
          company_id: string
          source: string
        }[]
      }
      review_opens_at: {
        Args: {
          _b: Omit<
            Database["public"]["Tables"]["bookings"]["Row"],
            Database["public"]["Tables"]["bookings"]["ComputedFields"]
          >
        }
        Returns: string
      }
      role_starts_at: {
        Args: { _entry: string; _starts: string }
        Returns: string
      }
      sales_code_key: { Args: { _text: string }; Returns: string }
      sales_team_analysis: {
        Args: { _job: string }
        Returns: {
          bonus_amount: number
          bonus_pct: number
          booking_id: string
          cash: number
          credit: number
          debit: number
          name: string
          other: number
          pix: number
          prev_events: number
          prev_per_hour: number
          professional_id: string
          role_label: string
          total: number
          worked_hours: number
        }[]
      }
      save_push_subscription: {
        Args: {
          _auth: string
          _endpoint: string
          _p256dh: string
          _user_agent?: string
        }
        Returns: undefined
      }
      save_training_material: {
        Args: {
          _categories: string[]
          _company: string
          _description: string
          _file_path: string
          _id: string
          _job?: string
          _kind: string
          _title: string
          _url: string
        }
        Returns: string
      }
      scope_job_company: { Args: { _job: string }; Returns: string }
      scope_role_ok: {
        Args: { _company: string; _role: string }
        Returns: boolean
      }
      seller_companies: {
        Args: Record<PropertyKey, never>
        Returns: {
          blocked: boolean
          city: string
          claimed: boolean
          company_id: string
          created_at: string
          document: string
          hires_30d: number
          invite_valid: boolean
          invited_contact: string
          invited_name: string
          jobs_30d: number
          jobs_total: number
          last_event: string
          name: string
          owner_name: string
          state: string
        }[]
      }
      seller_create_company: { Args: { _data: Json }; Returns: Json }
      seller_invite_info: { Args: { _token: string }; Returns: Json }
      seller_invoice_required: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      seller_renew_owner_invite: { Args: { _company: string }; Returns: string }
      seller_statement: { Args: Record<PropertyKey, never>; Returns: Json }
      send_job_team_message: {
        Args: { _body: string; _job: string; _target?: string }
        Returns: number
      }
      send_person_message: {
        Args: {
          _body: string
          _booking: string
          _place?: string
          _priority?: string
        }
        Returns: string
      }
      send_team_message: {
        Args: {
          _body: string
          _bookings?: string[]
          _job: string
          _place?: string
          _priority?: string
          _roles?: string[]
          _target?: string
        }
        Returns: number
      }
      service_fee_pct: { Args: Record<PropertyKey, never>; Returns: number }
      set_application_status: {
        Args: {
          _app: string
          _status: Database["public"]["Enums"]["application_status"]
        }
        Returns: undefined
      }
      set_booking_bonus: {
        Args: {
          _amount: number
          _booking: string
          _note?: string
          _pct?: number
        }
        Returns: undefined
      }
      set_booking_commission: {
        Args: { _booking: string; _pct: number }
        Returns: undefined
      }
      set_booking_sales: {
        Args: { _amount: number; _booking: string }
        Returns: number
      }
      set_company_blocked: {
        Args: { _blocked: boolean; _company: string; _reason?: string }
        Returns: undefined
      }
      set_company_pay_requires_exit: {
        Args: { _company: string; _on: boolean }
        Returns: undefined
      }
      set_company_size: {
        Args: {
          _business?: string
          _company: string
          _events: number
          _people: number
        }
        Returns: undefined
      }
      set_favorite_note: {
        Args: { _company: string; _note: string; _professional: string }
        Returns: undefined
      }
      set_identity_check: { Args: { _distance: number }; Returns: undefined }
      set_job_area: {
        Args: { _job: string; _lat: number; _lng: number }
        Returns: undefined
      }
      set_job_days: { Args: { _days: Json; _job: string }; Returns: number }
      set_job_location: {
        Args: { _job: string; _lat: number; _lng: number }
        Returns: undefined
      }
      set_job_register_methods: {
        Args: { _job: string; _methods: string[] }
        Returns: string[]
      }
      set_job_role_days: {
        Args: { _days: Json; _role: string }
        Returns: number
      }
      set_member_scope: {
        Args: {
          _auto_end?: boolean
          _categories: string[]
          _jobs?: string[]
          _member: string
        }
        Returns: undefined
      }
      set_my_email_notices: { Args: { _on: boolean }; Returns: undefined }
      set_my_face: {
        Args: { _consent: boolean; _descriptor: number[] }
        Returns: string
      }
      set_my_seller_pix: { Args: { _pix: string }; Returns: undefined }
      set_my_seller_profile: { Args: { _data: Json }; Returns: undefined }
      set_platform_setting: {
        Args: { _key: string; _value: Json }
        Returns: undefined
      }
      set_referrer: { Args: { _code: string }; Returns: boolean }
      set_role_kit: { Args: { _items: Json; _role: string }; Returns: number }
      set_role_register: {
        Args: { _on: boolean; _role: string }
        Returns: boolean
      }
      set_user_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"]; _user: string }
        Returns: undefined
      }
      setting_number: {
        Args: { _default: number; _key: string }
        Returns: number
      }
      signup_missing_text: { Args: { _pro: string }; Returns: string }
      submit_review: {
        Args: {
          _booking: string
          _comment?: string
          _rating: number
          _tags?: string[]
        }
        Returns: string
      }
      substitute_call_link: { Args: { _call: string }; Returns: string }
      substitute_link_info: {
        Args: { _token: string }
        Returns: {
          arrive_by: string
          city: string
          company_name: string
          ends_at: string
          open: boolean
          pay_amount: number
          role_label: string
          spots_left: number
          state: string
          title: string
        }[]
      }
      substitute_options: {
        Args: { _job: string }
        Returns: {
          avatar_url: string
          busy: boolean
          city: string
          completed_jobs: number
          full_name: string
          professional_id: string
          rating: number
          source: string
        }[]
      }
      support_thread: {
        Args: { _request: string }
        Returns: {
          author_name: string
          body: string
          created_at: string
          file_path: string
          from_girajob: boolean
          id: string
        }[]
      }
      switch_application: {
        Args: {
          _message?: string
          _new_job?: string
          _new_job_role?: string
          _old_application: string
        }
        Returns: string
      }
      switch_with_travel: {
        Args: {
          _city?: string
          _here_lat?: number
          _here_lng?: number
          _message?: string
          _new_job: string
          _new_job_role?: string
          _old_application: string
        }
        Returns: string
      }
      sync_job_roles: {
        Args: { _job: string; _roles: Json }
        Returns: undefined
      }
      team_message_recipients: {
        Args: { _job: string }
        Returns: {
          arrived_at: string
          avatar_url: string
          booking_id: string
          checked_in_at: string
          checked_out_at: string
          full_name: string
          professional_id: string
          role_id: string
          role_label: string
        }[]
      }
      track_job_event: {
        Args: { _job: string; _type: string }
        Returns: undefined
      }
      training_ask: {
        Args: { _booking: string; _material: string; _question: string }
        Returns: string
      }
      training_mark: {
        Args: { _ack: boolean; _booking: string; _material: string }
        Returns: undefined
      }
      unblock_professional: {
        Args: { _company: string; _pro: string }
        Returns: undefined
      }
      undo_payment_paid: {
        Args: { _payment: string; _reason: string }
        Returns: undefined
      }
      update_company_member: {
        Args: { _member: string; _name?: string; _perms: string[] }
        Returns: undefined
      }
      verify_notification_delivery: {
        Args: { _id: string; _token: string }
        Returns: boolean
      }
      verify_qr_token: {
        Args: { _token: string }
        Returns: {
          booking_id: string
          ends_at: string
          job_title: string
          professional_name: string
          starts_at: string
        }[]
      }
      whatsapp_status_rank: { Args: { _s: string }; Returns: number }
      withdraw_application: { Args: { _app: string }; Returns: undefined }
      write_audit: {
        Args: { _action: string; _details?: Json; _entity: string; _id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "contractor" | "professional" | "seller"
      application_status:
        | "applied"
        | "in_review"
        | "approved"
        | "rejected"
        | "withdrawn"
        | "hired"
      booking_status: "confirmed" | "cancelled" | "completed" | "no_show"
      job_status: "draft" | "published" | "paused" | "closed" | "filled"
      profile_status:
        | "incomplete"
        | "pending_verification"
        | "approved"
        | "rejected"
        | "blocked"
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
      app_role: ["admin", "contractor", "professional", "seller"],
      application_status: [
        "applied",
        "in_review",
        "approved",
        "rejected",
        "withdrawn",
        "hired",
      ],
      booking_status: ["confirmed", "cancelled", "completed", "no_show"],
      job_status: ["draft", "published", "paused", "closed", "filled"],
      profile_status: [
        "incomplete",
        "pending_verification",
        "approved",
        "rejected",
        "blocked",
      ],
    },
  },
} as const
