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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      calendar_events: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          event_date: string
          id: string
          title: string
        }
        Insert: {
          category?: string
          created_at?: string
          created_by?: string | null
          event_date: string
          id?: string
          title: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          event_date?: string
          id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_requests: {
        Row: {
          completed_at: string | null
          generated_pdf_url: string | null
          id: string
          payload: Json
          requested_at: string
          status: string
          student_id: string
          type: string
        }
        Insert: {
          completed_at?: string | null
          generated_pdf_url?: string | null
          id?: string
          payload?: Json
          requested_at?: string
          status?: string
          student_id: string
          type: string
        }
        Update: {
          completed_at?: string | null
          generated_pdf_url?: string | null
          id?: string
          payload?: Json
          requested_at?: string
          status?: string
          student_id?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "certificate_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      documents: {
        Row: {
          file_path: string
          id: string
          student_id: string
          type: string
          uploaded_at: string
          uploaded_by: string | null
        }
        Insert: {
          file_path: string
          id?: string
          student_id: string
          type: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          file_path?: string
          id?: string
          student_id?: string
          type?: string
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documents_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documents_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      faqs: {
        Row: {
          answer: string
          category: string
          created_at: string
          id: string
          keywords: string[]
          question: string
        }
        Insert: {
          answer: string
          category?: string
          created_at?: string
          id?: string
          keywords?: string[]
          question: string
        }
        Update: {
          answer?: string
          category?: string
          created_at?: string
          id?: string
          keywords?: string[]
          question?: string
        }
        Relationships: [
        ]
      }
      no_dues_checkpoints: {
        Row: {
          cleared_at: string | null
          cleared_by: string | null
          department_key: string
          due_amount: number | null
          remarks: string | null
          request_id: string
          status: string
        }
        Insert: {
          cleared_at?: string | null
          cleared_by?: string | null
          department_key: string
          due_amount?: number | null
          remarks?: string | null
          request_id: string
          status?: string
        }
        Update: {
          cleared_at?: string | null
          cleared_by?: string | null
          department_key?: string
          due_amount?: number | null
          remarks?: string | null
          request_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "no_dues_checkpoints_cleared_by_fkey"
            columns: ["cleared_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_dues_checkpoints_department_key_fkey"
            columns: ["department_key"]
            isOneToOne: false
            referencedRelation: "no_dues_departments"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "no_dues_checkpoints_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "no_dues_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      no_dues_departments: {
        Row: {
          is_conditional: boolean
          is_gating: boolean
          key: string
          name: string
          sort_order: number
        }
        Insert: {
          is_conditional?: boolean
          is_gating?: boolean
          key: string
          name: string
          sort_order: number
        }
        Update: {
          is_conditional?: boolean
          is_gating?: boolean
          key?: string
          name?: string
          sort_order?: number
        }
        Relationships: [
        ]
      }
      no_dues_requests: {
        Row: {
          cleared_at: string | null
          created_at: string
          dispensed_at: string | null
          dispensed_by: string | null
          id: string
          status: string
          student_id: string
        }
        Insert: {
          cleared_at?: string | null
          created_at?: string
          dispensed_at?: string | null
          dispensed_by?: string | null
          id?: string
          status?: string
          student_id: string
        }
        Update: {
          cleared_at?: string | null
          created_at?: string
          dispensed_at?: string | null
          dispensed_by?: string | null
          id?: string
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "no_dues_requests_dispensed_by_fkey"
            columns: ["dispensed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "no_dues_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      otp_challenges: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          purpose: string
          ref_id: string | null
          user_id: string
        }
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id?: string
          purpose: string
          ref_id?: string | null
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          purpose?: string
          ref_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "otp_challenges_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      print_bundle_items: {
        Row: {
          bundle_id: string
          document_id: string
        }
        Insert: {
          bundle_id: string
          document_id: string
        }
        Update: {
          bundle_id?: string
          document_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "print_bundle_items_bundle_id_fkey"
            columns: ["bundle_id"]
            isOneToOne: false
            referencedRelation: "print_bundles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "print_bundle_items_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      print_bundles: {
        Row: {
          cover_qr_url: string | null
          created_at: string
          created_by: string | null
          filters: Json
          id: string
          pdf_url: string | null
        }
        Insert: {
          cover_qr_url?: string | null
          created_at?: string
          created_by?: string | null
          filters?: Json
          id?: string
          pdf_url?: string | null
        }
        Update: {
          cover_qr_url?: string | null
          created_at?: string
          created_by?: string | null
          filters?: Json
          id?: string
          pdf_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "print_bundles_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          batch_year: number | null
          caste_category: string | null
          computer_code: string
          contact_number: string | null
          created_at: string
          dob: string
          email: string | null
          enrollment_code: string | null
          full_name: string
          id: string
          must_change_password: boolean
          role: Database["public"]["Enums"]["app_role"]
          sem: number | null
          year: number | null
          branch: string | null
          course: string | null
          religion: string | null
        }
        Insert: {
          batch_year?: number | null
          caste_category?: string | null
          computer_code: string
          contact_number?: string | null
          created_at?: string
          dob: string
          email?: string | null
          enrollment_code?: string | null
          full_name: string
          id: string
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          sem?: number | null
          branch?: string | null
          course?: string | null
          religion?: string | null
        }
        Update: {
          batch_year?: number | null
          caste_category?: string | null
          computer_code?: string
          contact_number?: string | null
          created_at?: string
          dob?: string
          email?: string | null
          enrollment_code?: string | null
          full_name?: string
          id?: string
          must_change_password?: boolean
          role?: Database["public"]["Enums"]["app_role"]
          sem?: number | null
          branch?: string | null
          course?: string | null
          religion?: string | null
        }
        Relationships: [
        ]
      }
      profile_change_requests: {
        Row: {
          created_at: string
          id: string
          ocr_matches: Json
          ocr_raw_text: string | null
          previous_values: Json
          proof_file_path: string
          proof_type: string
          requested_changes: Json
          requires_approval: boolean
          reviewed_at: string | null
          reviewer_id: string | null
          reviewer_remarks: string | null
          status: string
          student_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          ocr_matches?: Json
          ocr_raw_text?: string | null
          previous_values?: Json
          proof_file_path: string
          proof_type: string
          requested_changes: Json
          requires_approval: boolean
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_remarks?: string | null
          status?: string
          student_id: string
        }
        Update: {
          created_at?: string
          id?: string
          ocr_matches?: Json
          ocr_raw_text?: string | null
          previous_values?: Json
          proof_file_path?: string
          proof_type?: string
          requested_changes?: Json
          requires_approval?: boolean
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_remarks?: string | null
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_change_requests_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_change_requests_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_profile_details: {
        Row: {
          permanent_address: string | null
          local_address: string | null
          father_name: string | null
          mother_name: string | null
          parent_contact: string | null
          guardian_name: string | null
          guardian_relation: string | null
          guardian_contact: string | null
          blood_group: string | null
          tenth_school: string | null
          tenth_board: string | null
          twelfth_school: string | null
          twelfth_board: string | null
          tenth_percentage: number | null
          twelfth_percentage: number | null
          student_id: string
          updated_at: string
        }
        Insert: {
          permanent_address?: string | null
          local_address?: string | null
          father_name?: string | null
          mother_name?: string | null
          parent_contact?: string | null
          guardian_name?: string | null
          guardian_relation?: string | null
          guardian_contact?: string | null
          blood_group?: string | null
          tenth_school?: string | null
          tenth_board?: string | null
          twelfth_school?: string | null
          twelfth_board?: string | null
          tenth_percentage?: number | null
          twelfth_percentage?: number | null
          student_id: string
          updated_at?: string
        }
        Update: {
          permanent_address?: string | null
          local_address?: string | null
          father_name?: string | null
          mother_name?: string | null
          parent_contact?: string | null
          guardian_name?: string | null
          guardian_relation?: string | null
          guardian_contact?: string | null
          blood_group?: string | null
          tenth_school?: string | null
          tenth_board?: string | null
          twelfth_school?: string | null
          twelfth_board?: string | null
          tenth_percentage?: number | null
          twelfth_percentage?: number | null
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_profile_details_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_events: {
        Row: {
          bucket: string
          created_at: string
          id: number
        }
        Insert: {
          bucket: string
          created_at?: string
        }
        Update: {
          bucket?: string
          created_at?: string
        }
        Relationships: [
        ]
      }
      scholarship_application_documents: {
        Row: {
          application_id: string
          document_id: string
        }
        Insert: {
          application_id: string
          document_id: string
        }
        Update: {
          application_id?: string
          document_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scholarship_application_documents_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "scholarship_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scholarship_application_documents_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "documents"
            referencedColumns: ["id"]
          },
        ]
      }
      scholarship_applications: {
        Row: {
          admin_remarks: string | null
          coordinator_remarks: string | null
          created_at: string
          id: string
          nsp_details: Json
          status: string
          student_id: string
          updated_at: string
        }
        Insert: {
          admin_remarks?: string | null
          coordinator_remarks?: string | null
          created_at?: string
          id?: string
          nsp_details?: Json
          status?: string
          student_id: string
          updated_at?: string
        }
        Update: {
          admin_remarks?: string | null
          coordinator_remarks?: string | null
          created_at?: string
          id?: string
          nsp_details?: Json
          status?: string
          student_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scholarship_applications_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_departments: {
        Row: {
          department_key: string
          profile_id: string
        }
        Insert: {
          department_key: string
          profile_id: string
        }
        Update: {
          department_key?: string
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_departments_department_key_fkey"
            columns: ["department_key"]
            isOneToOne: false
            referencedRelation: "no_dues_departments"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "staff_departments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          answer: string | null
          created_at: string
          id: string
          query: string
          resolved_at: string | null
          status: string
          student_id: string
        }
        Insert: {
          answer?: string | null
          created_at?: string
          id?: string
          query: string
          resolved_at?: string | null
          status?: string
          student_id: string
        }
        Update: {
          answer?: string | null
          created_at?: string
          id?: string
          query?: string
          resolved_at?: string | null
          status?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_tickets_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      current_user_has_role: {
        Args: { _role: Database["public"]["Enums"]["app_role"] }
        Returns: boolean
      }
      can_clear_department: {
        Args: { _department_key: string }
        Returns: boolean
      }
      is_staff: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      issue_otp: {
        Args: {
          p_user_id: string
          p_purpose: string
          p_ref_id: string
          p_code_hash: string
          p_created_at: string
          p_expires_at: string
          p_only_if_none: boolean
        }
        Returns: string | null
      }
      start_no_dues_request: {
        Args: { p_student_id: string; p_uses_transport: boolean; p_hostel: string }
        Returns: string
      }
      prune_rate_limit_events: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      otp_register_attempt: {
        Args: { p_id: string; p_max: number }
        Returns: number
      }
    }
    Enums: {
      app_role: "admin" | "faculty" | "student"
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
      app_role: ["admin", "faculty", "student"],
    },
  },
} as const
